// Virtualized geometry with a visibility buffer and two-phase Hi-Z occlusion.
//
// Per frame:
//   1. Cull A: keep clusters whose LOD fits (own error ≤ threshold px <
//      parent error) inside the frustum that were visible last frame.
//   2. Draw them into the visibility buffer: an r32uint target holding
//      (cluster slot + 1) << 7 | triangle, plus depth.
//   3. Build a Hi-Z pyramid from that depth.
//   4. Cull B: test every LOD-and-frustum cluster against the pyramid,
//      remember the answer for next frame, and draw the visible ones that
//      phase A skipped into the same buffer.
//   5. In the main scene, a full-screen resolve pass reads the buffer,
//      rebuilds the triangle under each pixel, shades it, and writes its
//      depth, so greedy chunks and avatars depth-test against it.
//
// Phase B draws what phase A missed in the same frame, so a cluster coming
// out from behind a hill never pops in a frame late.
import {
  abs,
  atomicAdd,
  atomicStore,
  ceil,
  clamp,
  cross,
  Discard,
  distance,
  dot,
  float,
  floor,
  Fn,
  If,
  instanceIndex,
  int,
  ivec2,
  length,
  log2,
  max,
  min,
  mix,
  normalize,
  positionGeometry,
  screenCoordinate,
  select,
  smoothstep,
  sqrt,
  storage,
  textureLoad,
  uint,
  uniform,
  uniformArray,
  varying,
  vec2,
  vec3,
  vec4,
  vertexIndex,
} from "three/tsl"
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DepthTexture,
  FloatType,
  Frustum,
  IndirectStorageBufferAttribute,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  PlaneGeometry,
  RedIntegerFormat,
  RenderTarget,
  Scene,
  StorageBufferAttribute,
  UnsignedIntType,
  Vector3,
  Vector4,
  type ComputeNode,
  type Fog,
  type PerspectiveCamera,
  type WebGPURenderer,
} from "three/webgpu"
import { LEVEL0, NO_PARENT, type ClusterArena } from "./arena.ts"
import { hizLayout } from "./occlusion.ts"
import { CLUSTER_TRIANGLES } from "./packed.ts"
import { atlas, tileColor, type TslNode } from "./textures.ts"
import { TABLE_IDS, tileTable } from "./tiles.ts"

const SLOT_VERTICES = CLUSTER_TRIANGLES * 3
/** min() with arguments the TSL typings cannot narrow. */
const minOf = min as (a: TslNode, b: TslNode) => TslNode
/** Enough pyramid levels for a 65536-pixel-wide screen. */
const MAX_LEVELS = 16

export interface VirtualStats {
  /** Clusters drawn in phase A (visible last frame) and phase B (newly visible). */
  drawnA: number
  drawnB: number
  /** Clusters that passed LOD and frustum but were hidden behind the Hi-Z pyramid. */
  occluded: number
  /** Triangles of the clusters drawn in both phases. */
  triangles: number
}

/**
 * The tangent ratios (lo, hi) of a sphere along one screen axis: `a` is the
 * center's view-space coordinate on that axis, `z` its distance ahead, `r`
 * its radius. `ok` is false when a tangent passes behind the camera.
 */
function extent(a: TslNode, z: TslNode, r: TslNode): { ok: TslNode; lo: TslNode; hi: TslNode } {
  const d = sqrt(a.mul(a).add(z.mul(z)).sub(r.mul(r)))
  const low = r.mul(a).add(d.mul(z))
  const high: TslNode = d.mul(z).sub(r.mul(a))
  return {
    ok: low.greaterThan(0).and(high.greaterThan(0)),
    lo: d.mul(a).sub(r.mul(z)).div(low),
    hi: d.mul(a).add(r.mul(z)).div(high),
  }
}

/** The arena read through views that a vertex or fragment shader may bind (read-only). */
function arenaViews(arena: ClusterArena) {
  return {
    clusters: storage(arena.clusters, "vec4", arena.limits.clusters * 3).toReadOnly(),
    indices: storage(arena.indices, "uint", arena.limits.indices).toReadOnly(),
    vertices: storage(arena.vertices, "vec4", arena.limits.vertices).toReadOnly(),
    triangles: storage(arena.triangles, "uint", Math.ceil(arena.limits.indices / 3)).toReadOnly(),
  }
}

export class VirtualGeometry {
  /** The resolve pass: add it to the main scene. */
  readonly mesh: Mesh
  readonly arena: ClusterArena
  /** Allowed screen error in pixels. */
  threshold: number = 1
  /** Hi-Z occlusion culling (O toggles it, to compare). */
  occlusion: boolean = true

  #argsA = new IndirectStorageBufferAttribute(new Uint32Array([SLOT_VERTICES, 0, 0, 0]), 1)
  #argsB = new IndirectStorageBufferAttribute(new Uint32Array([SLOT_VERTICES, 0, 0, 0]), 1)
  #listA: StorageBufferAttribute
  #listB: StorageBufferAttribute
  #was: StorageBufferAttribute
  #counters = new StorageBufferAttribute(new Uint32Array(4), 1)
  #reset: ComputeNode
  #cullA: ComputeNode
  #cullB: ComputeNode | undefined
  #hizBuild: ComputeNode[] = []
  #sceneA = new Scene()
  #sceneB = new Scene()
  #target: RenderTarget
  #width = 0
  #height = 0

  // Camera and screen, set each frame.
  #eye = uniform(new Vector3())
  #forward = uniform(new Vector3())
  #planes = uniformArray(
    Array.from({ length: 6 }, () => new Vector4()),
    "vec4",
  )
  #view = uniform(new Matrix4())
  #viewProjection = uniform(new Matrix4())
  #cameraWorld = uniform(new Matrix4())
  #projection = uniform(new Vector4()) // p00, p11, p22, p32
  #near = uniform(0.1)
  #screen = uniform(new Vector4()) // width, height
  #pixelScale = uniform(1)
  #threshold = uniform(1)
  #end = uniform(0, "uint")
  #useOcclusion = uniform(1, "uint")
  #levels = uniformArray(
    Array.from({ length: MAX_LEVELS }, () => new Vector4()),
    "vec4",
  ) // width, height, offset, texel size in pixels
  #levelCount = uniform(1)
  #fogColor = uniform(new Color())
  #fogRange = uniform(new Vector4(1e9, 2e9, 0, 0))
  #frustum = new Frustum()
  #matrix = new Matrix4()
  /** One read-only view of the cluster table for the cull passes: two views of one buffer may not both be writable. */
  #clusters: TslNode

  constructor(arena: ClusterArena) {
    this.arena = arena
    const slots = arena.limits.clusters
    this.#clusters = storage(arena.clusters, "vec4", slots * 3).toReadOnly()
    this.#listA = new StorageBufferAttribute(new Uint32Array(slots), 1)
    this.#listB = new StorageBufferAttribute(new Uint32Array(slots), 1)
    this.#was = new StorageBufferAttribute(new Uint32Array(slots), 1)
    this.#target = new RenderTarget(1, 1, {
      type: UnsignedIntType,
      format: RedIntegerFormat,
      depthBuffer: true,
    })
    this.#target.depthTexture = new DepthTexture(1, 1, FloatType)

    const argsA = storage(this.#argsA, "uint", 4).toAtomic()
    const argsB = storage(this.#argsB, "uint", 4).toAtomic()
    const counters = storage(this.#counters, "uint", 4).toAtomic()
    this.#reset = Fn(() => {
      atomicStore(argsA.element(1), uint(0))
      atomicStore(argsB.element(1), uint(0))
      atomicStore(counters.element(0), uint(0))
      atomicStore(counters.element(1), uint(0))
    })().compute(1)
    const clusterTriangles = (i: TslNode): TslNode =>
      uint(this.#clusters.element(i.mul(3).add(2)).w)

    const was = storage(this.#was, "uint", slots)
    const listA = storage(this.#listA, "uint", slots)
    this.#cullA = Fn(() => {
      const i = instanceIndex
      If(i.lessThan(this.#end), () => {
        const keep = this.#lodAndFrustum(i).and(
          this.#useOcclusion.equal(uint(0)).or(was.element(i).equal(uint(1))),
        )
        If(keep, () => {
          listA.element(atomicAdd(argsA.element(1), uint(1))).assign(i)
          atomicAdd(counters.element(1), clusterTriangles(i))
        })
      })
    })().compute(slots, [64])

    this.#sceneA.add(this.#visibilityMesh(this.#listA, this.#argsA))
    this.#sceneB.add(this.#visibilityMesh(this.#listB, this.#argsB))
    this.mesh = this.#resolveMesh()
  }

  /**
   * Cull and draw the visibility buffer for `camera`. Call before the main
   * render, every frame; `fog` is the scene's, which the resolve pass applies itself.
   */
  update(
    renderer: WebGPURenderer,
    camera: PerspectiveCamera,
    width: number,
    height: number,
    fog?: Fog | null,
  ): void {
    if (width !== this.#width || height !== this.#height) this.#resize(width, height)
    camera.updateMatrixWorld()
    this.#matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.#frustum.setFromProjectionMatrix(this.#matrix, camera.coordinateSystem)
    this.#frustum.planes.forEach((plane, k) => {
      ;(this.#planes.array[k] as Vector4).set(
        plane.normal.x,
        plane.normal.y,
        plane.normal.z,
        plane.constant,
      )
    })
    this.#viewProjection.value.copy(this.#matrix)
    this.#view.value.copy(camera.matrixWorldInverse)
    this.#cameraWorld.value.copy(camera.matrixWorld)
    this.#eye.value.setFromMatrixPosition(camera.matrixWorld)
    camera.getWorldDirection(this.#forward.value)
    const p = camera.projectionMatrix.elements
    this.#projection.value.set(p[0]!, p[5]!, p[10]!, p[14]!)
    this.#near.value = camera.near
    this.#pixelScale.value = height / (2 * Math.tan((camera.fov * Math.PI) / 360))
    this.#threshold.value = this.threshold
    this.#end.value = this.arena.clusterEnd
    this.#useOcclusion.value = this.occlusion ? 1 : 0
    if (fog) {
      this.#fogColor.value.copy(fog.color)
      this.#fogRange.value.set(fog.near, fog.far, 0, 0)
    } else this.#fogRange.value.set(1e9, 2e9, 0, 0)

    const target = renderer.getRenderTarget()
    const autoClear = renderer.autoClear
    renderer.compute([this.#reset, this.#cullA])
    renderer.setRenderTarget(this.#target)
    renderer.autoClear = true
    renderer.render(this.#sceneA, camera)
    if (this.occlusion && this.#cullB) {
      renderer.compute([...this.#hizBuild, this.#cullB])
      renderer.autoClear = false
      renderer.render(this.#sceneB, camera)
    }
    renderer.setRenderTarget(target)
    renderer.autoClear = autoClear
  }

  /** Last frame's counts, read back from the GPU. */
  async stats(renderer: WebGPURenderer): Promise<VirtualStats> {
    const [a, b, c] = await Promise.all([
      renderer.getArrayBufferAsync(this.#argsA),
      renderer.getArrayBufferAsync(this.#argsB),
      renderer.getArrayBufferAsync(this.#counters),
    ])
    return {
      drawnA: new Uint32Array(a)[1]!,
      drawnB: new Uint32Array(b)[1]!,
      occluded: new Uint32Array(c)[0]!,
      triangles: new Uint32Array(c)[1]!,
    }
  }

  dispose(): void {
    for (const scene of [this.#sceneA, this.#sceneB]) {
      for (const child of scene.children as Mesh[]) {
        child.geometry.dispose()
        ;(child.material as MeshBasicNodeMaterial).dispose()
      }
    }
    this.mesh.geometry.dispose()
    ;(this.mesh.material as MeshBasicNodeMaterial).dispose()
    this.#target.dispose()
  }

  /** The LOD cut and frustum test, identical in both cull passes. */
  #lodAndFrustum(i: TslNode): TslNode {
    const clusters = this.#clusters
    const sphere = clusters.element(i.mul(3))
    const parent = clusters.element(i.mul(3).add(1))
    const meta = clusters.element(i.mul(3).add(2))
    const project = (error: TslNode, s: TslNode): TslNode =>
      error.mul(this.#pixelScale).div(max(distance(this.#eye, s.xyz).sub(s.w), 0.1))
    const fine = project(meta.x, sphere).lessThanEqual(this.#threshold)
    // Roots have no parent to hand over to; never do arithmetic on NO_PARENT.
    const coarse = meta.y
      .greaterThanEqual(NO_PARENT)
      .or(project(min(meta.y, 1e30), parent).greaterThan(this.#threshold))
    let keep = meta.w.greaterThan(0).and(fine).and(coarse)
    for (let k = 0; k < 6; k++) {
      const plane: TslNode = this.#planes.element(k)
      keep = keep.and(dot(plane.xyz, sphere.xyz).add(plane.w).greaterThanEqual(sphere.w.negate()))
    }
    return keep
  }

  /** The pyramid buffer, its build passes and the phase B cull depend on the screen size. */
  #resize(width: number, height: number): void {
    this.#width = width
    this.#height = height
    this.#target.setSize(width, height)
    this.#screen.value.set(width, height, 0, 0)
    const { levels, size } = hizLayout(width, height)
    levels.slice(0, MAX_LEVELS).forEach((l, k) => {
      ;(this.#levels.array[k] as Vector4).set(l.width, l.height, l.offset, 2 ** (k + 1))
    })
    this.#levelCount.value = Math.min(levels.length, MAX_LEVELS)
    const pyramid = new StorageBufferAttribute(new Float32Array(size), 1)
    const hiz = storage(pyramid, "float", size)

    // Each texel keeps the farthest depth of a 3 × 3 window below it (see occlusion.ts).
    const depth: TslNode = this.#target.depthTexture!
    this.#hizBuild = levels.map((level, k) =>
      Fn(() => {
        const i: TslNode = instanceIndex
        If(i.lessThan(uint(level.width * level.height)), () => {
          const x: TslNode = int(i.mod(uint(level.width)))
          const y: TslNode = int(i.div(uint(level.width)))
          const below: TslNode = k === 0 ? { width, height } : levels[k - 1]!
          let far: TslNode = float(0)
          for (let dy = 0; dy < 3; dy++) {
            for (let dx = 0; dx < 3; dx++) {
              const sx: TslNode = minOf(x.mul(2).add(dx), int(below.width - 1))
              const sy: TslNode = minOf(y.mul(2).add(dy), int(below.height - 1))
              const value =
                k === 0
                  ? textureLoad(depth, ivec2(sx, sy))
                  : hiz.element(
                      sy
                        .mul(below.width)
                        .add(sx)
                        .add(levels[k - 1]!.offset),
                    )
              far = max(far, value)
            }
          }
          hiz.element(i.add(uint(level.offset))).assign(far)
        })
      })().compute(level.width * level.height, [64]),
    )

    const was = storage(this.#was, "uint", this.arena.limits.clusters)
    const listB = storage(this.#listB, "uint", this.arena.limits.clusters)
    const argsB = storage(this.#argsB, "uint", 4).toAtomic()
    const counters = storage(this.#counters, "uint", 4).toAtomic()
    const clusters = this.#clusters
    this.#cullB = Fn(() => {
      const i = instanceIndex
      If(i.lessThan(this.#end), () => {
        const candidate = this.#lodAndFrustum(i)
        const hidden = this.#hidden(clusters.element(i.mul(3)), hiz)
        const visible = candidate.and(hidden.not())
        If(visible.and(was.element(i).equal(uint(0))), () => {
          listB.element(atomicAdd(argsB.element(1), uint(1))).assign(i)
          atomicAdd(counters.element(1), uint(clusters.element(i.mul(3).add(2)).w))
        })
        If(candidate.and(hidden), () => {
          atomicAdd(counters.element(0), uint(1))
        })
        was.element(i).assign(select(visible, uint(1), uint(0)))
      })
    })().compute(this.arena.limits.clusters, [64])
  }

  /** The shader twin of occlusion.ts: projectSphere, then hiddenBehind. */
  #hidden(sphere: TslNode, hiz: TslNode): TslNode {
    const result = uint(0).toVar()
    const c = this.#view.mul(vec4(sphere.xyz, 1))
    const r = sphere.w
    const z = c.z.negate()
    If(z.greaterThanEqual(r.add(this.#near)), () => {
      const ex: TslNode = extent(c.x, z, r)
      const ey: TslNode = extent(c.y, z, r)
      If(ex.ok.and(ey.ok), () => {
        const [p00, p11, p22, p32] = [
          this.#projection.x,
          this.#projection.y,
          this.#projection.z,
          this.#projection.w,
        ]
        const w: TslNode = this.#screen.x
        const h: TslNode = this.#screen.y
        const u0: TslNode = clamp(ex.lo.mul(p00).mul(0.5).add(0.5), 0, 1).mul(w)
        const u1: TslNode = clamp(ex.hi.mul(p00).mul(0.5).add(0.5), 0, 1).mul(w)
        const v0: TslNode = clamp(float(0.5).sub(ey.hi.mul(p11).mul(0.5)), 0, 1).mul(h)
        const v1: TslNode = clamp(float(0.5).sub(ey.lo.mul(p11).mul(0.5)), 0, 1).mul(h)
        const span: TslNode = max(max(u1.sub(u0), v1.sub(v0)), 1)
        const level: TslNode = int(min(max(ceil(log2(span)).sub(1), 0), this.#levelCount.sub(1)))
        const info: TslNode = this.#levels.element(level)
        const lw: TslNode = int(info.x)
        const lh: TslNode = int(info.y)
        const x0: TslNode = minOf(int(floor(u0.div(info.w))), lw.sub(1))
        const y0: TslNode = minOf(int(floor(v0.div(info.w))), lh.sub(1))
        const x1: TslNode = min(x0.add(1), lw.sub(1))
        const y1: TslNode = min(y0.add(1), lh.sub(1))
        const at: TslNode = (x: TslNode, y: TslNode): TslNode =>
          hiz.element(int(info.z).add(y.mul(lw)).add(x))
        const far: TslNode = max(max(at(x0, y0), at(x1, y0)), max(at(x0, y1), at(x1, y1)))
        const nearest: TslNode = z.sub(r)
        const depth: TslNode = p22.mul(nearest.negate()).add(p32).div(nearest)
        result.assign(select(depth.greaterThan(far), uint(1), uint(0)))
      })
    })
    return result.equal(uint(1))
  }

  /** One phase's draw into the visibility buffer: one instance per listed cluster. */
  #visibilityMesh(list: StorageBufferAttribute, args: IndirectStorageBufferAttribute): Mesh {
    const { clusters, indices, vertices } = arenaViews(this.arena)
    const listed = storage(list, "uint", this.arena.limits.clusters).toReadOnly()
    const slot = listed.element(instanceIndex)
    const meta = clusters.element(slot.mul(3).add(2))
    const triangle = vertexIndex.div(3)
    const live = triangle.lessThan(uint(meta.w))
    const own = vertices.element(indices.element(uint(meta.z).add(vertexIndex)))
    const material = new MeshBasicNodeMaterial()
    // Slots past the cluster's triangles all land on one point: zero area, nothing drawn.
    material.positionNode = select(live, own.xyz, vec3(0, 0, 0))
    material.fragmentNode = varying(slot.add(1).shiftLeft(7).bitOr(triangle)).setInterpolation(
      "flat",
    )
    const geometry = new BufferGeometry()
    // Never read: positions come from the arena. It only sets the vertex count.
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(SLOT_VERTICES * 3), 3))
    geometry.setIndirect(args)
    const mesh = new Mesh(geometry, material)
    mesh.frustumCulled = false
    return mesh
  }

  /** The full-screen pass that turns the visibility buffer into color and depth. */
  #resolveMesh(): Mesh {
    const { clusters, indices, vertices, triangles } = arenaViews(this.arena)
    const tiles = uniformArray(tileTable(), "float")
    const id: TslNode = textureLoad(this.#target.texture, ivec2(screenCoordinate.xy)).x
    const slot = id.shiftRight(7).sub(1)
    const triangle = id.bitAnd(127)
    const meta = clusters.element(slot.mul(3).add(2))
    const first = uint(meta.z).add(triangle.mul(3))
    const p0 = vertices.element(indices.element(first))
    const p1 = vertices.element(indices.element(first.add(1)))
    const p2 = vertices.element(indices.element(first.add(2)))
    const n = normalize(cross(p1.xyz.sub(p0.xyz), p2.xyz.sub(p0.xyz)))

    // The view ray through this pixel, met with the triangle's plane.
    const ndc = vec2(
      screenCoordinate.x.div(this.#screen.x).mul(2).sub(1),
      float(1).sub(screenCoordinate.y.div(this.#screen.y).mul(2)),
    )
    const rayView = vec3(ndc.x.div(this.#projection.x), ndc.y.div(this.#projection.y), -1)
    const ray = normalize(this.#cameraWorld.mul(vec4(rayView, 0)).xyz)
    const t = dot(p0.xyz.sub(this.#eye), n).div(dot(ray, n))
    const wp = this.#eye.add(ray.mul(t))

    // Barycentric weights of the hit, for the corner occlusion.
    const e0 = p1.xyz.sub(p0.xyz)
    const e1 = p2.xyz.sub(p0.xyz)
    const e2 = wp.sub(p0.xyz)
    const d00 = dot(e0, e0)
    const d01 = dot(e0, e1)
    const d11 = dot(e1, e1)
    const d20 = dot(e2, e0)
    const d21 = dot(e2, e1)
    const denominator = d00.mul(d11).sub(d01.mul(d01))
    const b1 = d11.mul(d20).sub(d01.mul(d21)).div(denominator)
    const b2 = d00.mul(d21).sub(d01.mul(d20)).div(denominator)
    const b0 = float(1).sub(b1).sub(b2)
    const data = triangles.element(uint(meta.z).div(3).add(triangle))
    const level0 = data.bitAnd(uint(LEVEL0)).notEqual(uint(0))
    const corner = (k: number): TslNode => float(data.shiftRight(uint(8 + k * 2)).bitAnd(uint(3)))
    const occlusion = select(
      level0,
      b0
        .mul(corner(0))
        .add(b1.mul(corner(1)))
        .add(b2.mul(corner(2))),
      float(3),
    )
    const block = select(level0, data.bitAnd(uint(255)), uint(p0.w))

    // Same tiles, block coordinates and light as the greedy mesher.
    const ax = abs(n)
    const upright = ax.y.greaterThanEqual(max(ax.x, ax.z))
    const alongX = ax.x.greaterThanEqual(ax.z)
    const uv = select(upright, wp.xz, select(alongX, vec2(wp.z, wp.y), vec2(wp.x, wp.y)))
    const face = select(n.y.greaterThan(0.5), int(0), select(n.y.lessThan(-0.5), int(2), int(1)))
    const tile = tiles.element(
      int(minOf(block, uint(TABLE_IDS - 1)))
        .mul(3)
        .add(face),
    )
    // No screen derivatives across a full-screen pass: the mip level comes from
    // how much of a block one pixel covers. 16 texels per block; 4 levels down a tile is 1 texel.
    const reach = length(wp.sub(this.#eye))
    const perPixel = reach.div(this.#pixelScale.mul(max(abs(dot(n, ray)), 0.25)))
    const lod = clamp(log2(perPixel.mul(16)), 0, 4)
    const shade = select(
      upright,
      float(0.75).add(n.y.mul(0.25)),
      select(alongX, float(0.8), float(0.7)),
    )
    const light = shade.mul(float(0.45).add(occlusion.mul(0.55 / 3)))
    const lit = tileColor(atlas(), uv, tile, lod).mul(light)
    const fogged = mix(
      lit,
      this.#fogColor,
      smoothstep(this.#fogRange.x, this.#fogRange.y, dot(wp.sub(this.#eye), this.#forward)),
    )
    const clip = this.#viewProjection.mul(vec4(wp, 1))

    const material = new MeshBasicNodeMaterial()
    material.fog = false
    material.vertexNode = vec4(positionGeometry.xy, 0, 1)
    material.colorNode = Fn(() => {
      If(id.equal(uint(0)), () => {
        Discard()
      })
      return fogged
    })()
    material.depthNode = clip.z.div(clip.w)
    const mesh = new Mesh(new PlaneGeometry(2, 2), material)
    mesh.frustumCulled = false
    // First among opaque objects, so greedy chunks and avatars depth-test against it.
    mesh.renderOrder = -1000
    return mesh
  }
}
