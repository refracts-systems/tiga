import type { Matrix4 } from "three"

// The grid of boxes in WebGPU without three: the least a hand-written renderer
// does for the same picture. No scene graph, no culling, no materials.

const shader = /* wgsl */ `
struct Frame { viewProjection: mat4x4f, color: vec4f }
@group(0) @binding(0) var<uniform> frame: Frame;
@group(1) @binding(0) var<uniform> model: mat4x4f;

@vertex fn single(@location(0) position: vec3f) -> @builtin(position) vec4f {
  return frame.viewProjection * model * vec4f(position, 1);
}
@vertex fn instanced(
  @location(0) position: vec3f,
  @location(1) a: vec4f, @location(2) b: vec4f, @location(3) c: vec4f, @location(4) d: vec4f,
) -> @builtin(position) vec4f {
  return frame.viewProjection * mat4x4f(a, b, c, d) * vec4f(position, 1);
}
@fragment fn paint() -> @location(0) vec4f { return frame.color; }
`

export interface NativeGridOptions {
  device: GPUDevice
  width: number
  height: number
  /** Of one box, from three's BoxGeometry. */
  vertices: Float32Array<ArrayBuffer>
  indices: Uint16Array<ArrayBuffer>
  positions: ReadonlyArray<readonly [number, number, number]>
  /** Linear RGB, as three's render target holds it. */
  color: readonly [number, number, number]
  /** One draw for all boxes; else one draw, one vertex and one index buffer per box, as in JSX. */
  instanced: boolean
}

export interface NativeGrid {
  render(viewProjection: Matrix4): void
  /** RGBA bytes of the last render, without row padding. */
  read(): Promise<Uint8Array>
}

export function nativeGrid(options: NativeGridOptions): NativeGrid {
  const { device, width, height, positions, instanced } = options
  const count = positions.length

  const upload = (data: Float32Array<ArrayBuffer> | Uint16Array<ArrayBuffer>, usage: number) => {
    const buffer = device.createBuffer({
      size: Math.ceil(data.byteLength / 4) * 4,
      usage: usage | GPUBufferUsage.COPY_DST,
    })
    device.queue.writeBuffer(buffer, 0, data)
    return buffer
  }

  const frameData = new Float32Array(20)
  frameData.set([...options.color, 1], 16)
  const frameBuffer = upload(frameData, GPUBufferUsage.UNIFORM)

  // Column-major translations: packed for instancing, 256 bytes apart as dynamic offsets.
  const stride = instanced ? 16 : device.limits.minUniformBufferOffsetAlignment / 4
  const models = new Float32Array(count * stride)
  positions.forEach(([x, y, z], i) => {
    models.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1], i * stride)
  })
  const modelBuffer = upload(models, instanced ? GPUBufferUsage.VERTEX : GPUBufferUsage.UNIFORM)

  const boxes = Array.from({ length: instanced ? 1 : count }, () => ({
    vertices: upload(options.vertices, GPUBufferUsage.VERTEX),
    indices: upload(options.indices, GPUBufferUsage.INDEX),
  }))

  const frameLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {} },
    ],
  })
  const modelLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { hasDynamicOffset: true } },
    ],
  })
  const frameGroup = device.createBindGroup({
    layout: frameLayout,
    entries: [{ binding: 0, resource: { buffer: frameBuffer } }],
  })
  const modelGroup = instanced
    ? undefined
    : device.createBindGroup({
        layout: modelLayout,
        entries: [{ binding: 0, resource: { buffer: modelBuffer, size: 64 } }],
      })

  const module = device.createShaderModule({ code: shader })
  const buffers: GPUVertexBufferLayout[] = [
    { arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: "float32x3" }] },
  ]
  if (instanced) {
    buffers.push({
      arrayStride: 64,
      stepMode: "instance",
      attributes: [0, 1, 2, 3].map((column) => ({
        shaderLocation: column + 1,
        offset: column * 16,
        format: "float32x4" as const,
      })),
    })
  }
  const pipeline = device.createRenderPipeline({
    layout: device.createPipelineLayout({
      bindGroupLayouts: instanced ? [frameLayout] : [frameLayout, modelLayout],
    }),
    vertex: { module, entryPoint: instanced ? "instanced" : "single", buffers },
    fragment: { module, entryPoint: "paint", targets: [{ format: "rgba8unorm" }] },
    primitive: { topology: "triangle-list", cullMode: "back" },
    depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less-equal" },
  })

  const color = device.createTexture({
    size: [width, height],
    format: "rgba8unorm",
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  })
  const depth = device.createTexture({
    size: [width, height],
    format: "depth24plus",
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
  })
  const colorView = color.createView()
  const depthView = depth.createView()

  return {
    render(viewProjection) {
      frameData.set(viewProjection.elements, 0)
      device.queue.writeBuffer(frameBuffer, 0, frameData)
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          { view: colorView, loadOp: "clear", storeOp: "store", clearValue: [0, 0, 0, 1] },
        ],
        depthStencilAttachment: {
          view: depthView,
          depthClearValue: 1,
          depthLoadOp: "clear",
          depthStoreOp: "store",
        },
      })
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, frameGroup)
      if (modelGroup) {
        for (let i = 0; i < count; i++) {
          const box = boxes[i]!
          pass.setBindGroup(1, modelGroup, [i * stride * 4])
          pass.setVertexBuffer(0, box.vertices)
          pass.setIndexBuffer(box.indices, "uint16")
          pass.drawIndexed(options.indices.length)
        }
      } else {
        const box = boxes[0]!
        pass.setVertexBuffer(0, box.vertices)
        pass.setVertexBuffer(1, modelBuffer)
        pass.setIndexBuffer(box.indices, "uint16")
        pass.drawIndexed(options.indices.length, count)
      }
      pass.end()
      device.queue.submit([encoder.finish()])
    },

    async read() {
      const bytesPerRow = Math.ceil((width * 4) / 256) * 256
      const buffer = device.createBuffer({
        size: bytesPerRow * height,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      })
      const encoder = device.createCommandEncoder()
      encoder.copyTextureToBuffer({ texture: color }, { buffer, bytesPerRow }, [width, height])
      device.queue.submit([encoder.finish()])
      await buffer.mapAsync(GPUMapMode.READ)
      const padded = new Uint8Array(buffer.getMappedRange())
      const pixels = new Uint8Array(width * height * 4)
      for (let y = 0; y < height; y++) {
        const start = y * bytesPerRow
        pixels.set(padded.subarray(start, start + width * 4), y * width * 4)
      }
      buffer.destroy()
      return pixels
    },
  }
}
