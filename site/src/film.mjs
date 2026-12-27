import { GaussKernel, LookupTexture } from "postprocessing"
import { NoColorSpace } from "three"
import { RenderPipeline, WebGPURenderer } from "three/webgpu"
import {
  dot,
  interleavedGradientNoise,
  mix,
  pass,
  rtt,
  screenCoordinate,
  smoothstep,
  texture3D,
  textureSize,
  uv,
  vec2,
  vec3,
  vec4,
} from "three/tsl"

// Store a gently split-toned print curve in a square-root domain. This
// gives the shadows more entries and preserves light above diffuse white.
const size = 32
const range = 2.25
function response(value) {
  const x = Math.max(0, value)
  const toe = x * (0.74 + (0.36 * x) / (0.056 + x))
  const knee = 0.54
  return toe < knee ? toe : knee + (1 - knee) * (1 - Math.exp((knee - toe) / (1 - knee)))
}

export function winterLut() {
  const lut = LookupTexture.createNeutral(size)
  const values = lut.image.data
  for (let i = 0; i < values.length; i += 4) {
    const r = values[i] ** 2 * range
    const g = values[i + 1] ** 2 * range
    const b = values[i + 2] ** 2 * range
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    // Keep the moonlit snow neutral as it approaches white. Reduce blue
    // saturation in the shadows and retain warm mids around the entrance.
    const glow = Math.min(1, Math.max(0, (r - b) * 2.5))
    const cold = 0.18 * (1 - glow)
    values[i] = Math.sqrt(response(r + (y - r) * cold + glow * y * 0.056))
    values[i + 1] = Math.sqrt(response(g + (y - g) * cold + y * 0.024))
    values[i + 2] = Math.sqrt(response(b + (y - b) * cold - glow * y * 0.032))
  }
  lut.colorSpace = NoColorSpace
  lut.convertToUint8()
  lut.needsUpdate = true
  return lut
}

// pmndrs pairs adjacent taps to use bilinear interpolation. Do the two
// convolutions at quarter width and height, in linear light before grading.
function spread(source, horizontal) {
  const { linearOffsets, linearWeights } = new GaussKernel(17, 3)
  const step = (horizontal ? vec2(1, 0) : vec2(0, 1)).div(vec2(textureSize(source)))
  let sum = source.rgb.mul(linearWeights[0])
  for (let i = 1; i < linearWeights.length; i++) {
    const offset = step.mul(linearOffsets[i])
    const pair = source.sample(uv().add(offset)).rgb.add(source.sample(uv().sub(offset)).rgb)
    sum = sum.add(pair.mul(linearWeights[i]))
  }
  return small(sum)
}

function small(rgb) {
  return rtt(vec4(rgb, 1), null, null, { resolutionScale: 0.25, depthBuffer: false })
}

function photograph(renderer, scene, camera) {
  const exposure = pass(scene, camera)
  const image = exposure.getTextureNode()
  const lut = winterLut()
  // Extract actual luminous pixels. A cool white roof should not leak
  // across the sky like a window or a lantern.
  const heat = smoothstep(0.12, 0.53, image.r.sub(image.b))
  const bright = smoothstep(0.24, 0.92, dot(image.rgb, vec3(0.3, 0.59, 0.11)))
  const highlights = small(image.rgb.mul(heat).mul(bright))
  const horizontal = spread(highlights, true)
  const bloom = spread(horizontal, false)
  const radius = uv().sub(0.5)
  const falloff = dot(radius, radius).mul(0.39).oneMinus()
  const light = image.rgb.add(bloom.rgb.mul(vec3(0.53, 0.31, 0.19))).mul(falloff)
  // Resolve partial MSAA coverage before the curve, then restore the premultiplied edge.
  const alpha = image.a
  const linear = light.div(alpha.max(0.001)).max(0)
  const coords = linear
    .div(range)
    .sqrt()
    .saturate()
    .mul((size - 1) / size)
    .add(0.5 / size)
  const print = texture3D(lut, coords).rgb
  // Fine monochromatic grain stays still when motion is paused.
  const grain = interleavedGradientNoise(screenCoordinate).sub(0.5).mul(0.013)
  const negative = print.add(grain).max(0)
  const graded = negative.mul(negative)
  const pipeline = new RenderPipeline(renderer, vec4(mix(linear, graded, 0.93).mul(alpha), alpha))
  return {
    render: () => pipeline.render(),
    dispose() {
      pipeline.dispose()
      for (const node of [exposure, highlights, horizontal, bloom]) node.dispose()
      lut.dispose()
    },
  }
}

// Tiga schedules the frames and manages device loss. Only intercept the
// landing camera. Nested pass draws go directly to their own render targets.
class WinterRenderer extends WebGPURenderer {
  render(scene, camera) {
    if (!scene.isScene || !camera.isPerspectiveCamera || this.getRenderTarget()) {
      return super.render(scene, camera)
    }
    this.photo ??= photograph(this, scene, camera)
    this.photo.render()
  }
  dispose() {
    this.photo?.dispose()
    this.photo = null
    super.dispose()
  }
}

export const createWinterRenderer = (defaults) => new WinterRenderer(defaults)
