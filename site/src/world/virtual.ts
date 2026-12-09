// Virtualized geometry: every resident cluster in the arena is drawn by one
// compute pass and one indirect draw.
//
// Each frame, the cull pass looks at every cluster slot and keeps a cluster
// when its own error projects to at most `threshold` pixels, its parent's to
// more, and its sphere touches the view frustum. Kept clusters go into a list
// through an atomic counter, which is also the instance count of the draw.
// The draw has one instance per kept cluster and 372 vertices per instance
// (124 triangles); the vertex shader fetches its triangle from the arena, and
// slots past a cluster's triangle count collapse to nothing.
//
// Level 0 triangles carry their block and corner occlusion; coarser ones take
// the block of their first vertex and draw without occlusion.
import {
  abs,
  atomicAdd,
  atomicStore,
  cross,
  distance,
  dot,
  float,
  Fn,
  If,
  instanceIndex,
  int,
  max,
  min,
  normalize,
  positionWorld,
  select,
  storage,
  uint,
  uniform,
  uniformArray,
  varying,
  vec2,
  vec3,
  vertexIndex,
} from "three/tsl"
import {
  BufferAttribute,
  BufferGeometry,
  Frustum,
  IndirectStorageBufferAttribute,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  StorageBufferAttribute,
  Vector3,
  Vector4,
  type ComputeNode,
  type PerspectiveCamera,
  type WebGPURenderer,
} from "three/webgpu"
import { LEVEL0, NO_PARENT, type ClusterArena } from "./arena.ts"
import { CLUSTER_TRIANGLES } from "./packed.ts"
import { atlas, tileColor, type TslNode } from "./textures.ts"
import { TABLE_IDS, tileTable } from "./tiles.ts"

const SLOT_VERTICES = CLUSTER_TRIANGLES * 3

export class VirtualGeometry {
  readonly mesh: Mesh
  readonly arena: ClusterArena
  /** Allowed screen error in pixels. */
  threshold: number = 1
  #args: IndirectStorageBufferAttribute
  #reset: ComputeNode
  #cull: ComputeNode
  #eye = uniform(new Vector3())
  #planes = uniformArray(
    Array.from({ length: 6 }, () => new Vector4()),
    "vec4",
  )
  #pixelScale = uniform(1)
  #threshold = uniform(1)
  #end = uniform(0, "uint")
  #frustum = new Frustum()
  #matrix = new Matrix4()

  constructor(arena: ClusterArena) {
    this.arena = arena
    const slots = arena.limits.clusters
    this.#args = new IndirectStorageBufferAttribute(new Uint32Array([SLOT_VERTICES, 0, 0, 0]), 1)
    const visible = new StorageBufferAttribute(new Uint32Array(slots), 1)

    // Compute side: read-write and atomic views.
    const args = storage(this.#args, "uint", 4).toAtomic()
    const list = storage(visible, "uint", slots)
    const clusters = storage(arena.clusters, "vec4", slots * 3)
    const project = (error: TslNode, sphere: TslNode): TslNode =>
      error.mul(this.#pixelScale).div(max(distance(this.#eye, sphere.xyz).sub(sphere.w), 0.1))

    this.#reset = Fn(() => {
      atomicStore(args.element(1), uint(0))
    })().compute(1)

    this.#cull = Fn(() => {
      const i = instanceIndex
      If(i.lessThan(this.#end), () => {
        const sphere = clusters.element(i.mul(3))
        const parent = clusters.element(i.mul(3).add(1))
        const meta = clusters.element(i.mul(3).add(2))
        const fine = project(meta.x, sphere).lessThanEqual(this.#threshold)
        // Roots have no parent to hand over to; never do arithmetic on NO_PARENT.
        const coarse = meta.y
          .greaterThanEqual(NO_PARENT)
          .or(project(min(meta.y, 1e30), parent).greaterThan(this.#threshold))
        let keep = meta.w.greaterThan(0).and(fine).and(coarse)
        for (let k = 0; k < 6; k++) {
          const plane: TslNode = this.#planes.element(k)
          keep = keep.and(
            dot(plane.xyz, sphere.xyz).add(plane.w).greaterThanEqual(sphere.w.negate()),
          )
        }
        If(keep, () => {
          const slot = atomicAdd(args.element(1), uint(1))
          list.element(slot).assign(i)
        })
      })
    })().compute(slots, [64])

    this.mesh = new Mesh(this.#geometry(), this.#material(visible))
    this.mesh.frustumCulled = false
    this.mesh.matrixAutoUpdate = false
  }

  /** Run the cull pass for `camera` at a drawing buffer `height` pixels tall. Call before rendering. */
  update(renderer: WebGPURenderer, camera: PerspectiveCamera, height: number): void {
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
    this.#eye.value.setFromMatrixPosition(camera.matrixWorld)
    this.#pixelScale.value = height / (2 * Math.tan((camera.fov * Math.PI) / 360))
    this.#threshold.value = this.threshold
    this.#end.value = this.arena.clusterEnd
    renderer.compute([this.#reset, this.#cull])
  }

  /** How many clusters the last cull pass kept, read back from the GPU. */
  async drawnClusters(renderer: WebGPURenderer): Promise<number> {
    const buffer = await renderer.getArrayBufferAsync(this.#args)
    return new Uint32Array(buffer)[1]!
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as MeshBasicNodeMaterial).dispose()
  }

  #geometry(): BufferGeometry {
    const geometry = new BufferGeometry()
    // Never read: the vertex shader takes positions from the arena. It only sets the vertex count.
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(SLOT_VERTICES * 3), 3))
    geometry.setIndirect(this.#args)
    return geometry
  }

  #material(visible: StorageBufferAttribute): MeshBasicNodeMaterial {
    const { arena } = this
    const slots = arena.limits.clusters
    const list = storage(visible, "uint", slots).toReadOnly()
    const clusters = storage(arena.clusters, "vec4", slots * 3).toReadOnly()
    const indices = storage(arena.indices, "uint", arena.limits.indices).toReadOnly()
    const vertices = storage(arena.vertices, "vec4", arena.limits.vertices).toReadOnly()
    const triangles = storage(
      arena.triangles,
      "uint",
      Math.ceil(arena.limits.indices / 3),
    ).toReadOnly()
    const tiles = uniformArray(tileTable(), "float")

    // Vertex stage.
    const cluster = list.element(instanceIndex)
    const meta = clusters.element(cluster.mul(3).add(2))
    const triangle = vertexIndex.div(3)
    const corner = vertexIndex.mod(3)
    const live = triangle.lessThan(uint(meta.w))
    const first = uint(meta.z).add(triangle.mul(3))
    const p0 = vertices.element(indices.element(first))
    const p1 = vertices.element(indices.element(first.add(1)))
    const p2 = vertices.element(indices.element(first.add(2)))
    const own = vertices.element(indices.element(first.add(corner)))
    const data = triangles.element(uint(meta.z).div(3).add(triangle))
    const level0 = data.bitAnd(uint(LEVEL0)).notEqual(uint(0))
    const block = select(level0, data.bitAnd(uint(255)), uint(p0.w))
    const level = select(
      level0,
      data.shiftRight(uint(8).add(corner.mul(2))).bitAnd(uint(3)),
      uint(3),
    )
    const normal = normalize(cross(p1.xyz.sub(p0.xyz), p2.xyz.sub(p0.xyz)))

    const material = new MeshBasicNodeMaterial()
    // Slots past the cluster's triangles all land on one point: zero area, nothing drawn.
    material.positionNode = select(live, own.xyz, vec3(0, 0, 0))

    // Fragment stage: per-triangle values stay flat, occlusion blends across the face.
    const n = varying(normal).setInterpolation("flat")
    const id = varying(float(block)).setInterpolation("flat")
    const occlusion = varying(float(level))
    const ax = abs(n)
    const upright = ax.y.greaterThanEqual(max(ax.x, ax.z))
    const alongX = ax.x.greaterThanEqual(ax.z)
    const wp = positionWorld
    // Same block coordinates as the greedy mesher: tops on x/z, sides with v up the y axis.
    const uv = select(upright, wp.xz, select(alongX, vec2(wp.z, wp.y), vec2(wp.x, wp.y)))
    const face = select(n.y.greaterThan(0.5), int(0), select(n.y.lessThan(-0.5), int(2), int(1)))
    const tile = tiles.element(
      int(min(id, TABLE_IDS - 1))
        .mul(3)
        .add(face),
    )
    // Face light as in the mesher (top 1, x sides 0.8, z sides 0.7, bottom 0.5), and
    // occlusion 0..3 → 0.45..1, close to the mesher's table.
    const shade = select(
      upright,
      float(0.75).add(n.y.mul(0.25)),
      select(alongX, float(0.8), float(0.7)),
    )
    const light = shade.mul(float(0.45).add(occlusion.mul(0.55 / 3)))
    material.colorNode = tileColor(atlas(), uv, tile).mul(light)
    return material
  }
}
