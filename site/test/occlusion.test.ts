// The Hi-Z math the cull shader mirrors: sphere boxes, the pyramid, and the
// hidden test, checked against brute force.
import { PerspectiveCamera, Vector3 } from "three"
import { describe, expect, it } from "vitest"
import { buildHiZ, depthAt, hiddenBehind, projectSphere } from "../src/world/occlusion.ts"

/** A small deterministic random source. */
function random(seed: number): () => number {
  let s = seed
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

describe("projectSphere", () => {
  it("bounds every point of the sphere, and tightly", () => {
    const camera = new PerspectiveCamera(70, 16 / 9, 0.1, 400)
    camera.updateProjectionMatrix()
    const p = camera.projectionMatrix.elements
    const rand = random(7)
    let checked = 0
    for (let n = 0; n < 200; n++) {
      const center: [number, number, number] = [
        (rand() - 0.5) * 60,
        (rand() - 0.5) * 40,
        -2 - rand() * 120,
      ]
      const radius = 0.2 + rand() * 6
      const box = projectSphere(center, radius, 0.1, p[0]!, p[5]!)
      if (!box) continue
      checked++
      let lo = [Infinity, Infinity]
      let hi = [-Infinity, -Infinity]
      for (let k = 0; k < 4000; k++) {
        // Uniform points on the sphere.
        const zc = rand() * 2 - 1
        const t = rand() * Math.PI * 2
        const s = Math.sqrt(1 - zc * zc)
        const v = new Vector3(
          center[0] + radius * s * Math.cos(t),
          center[1] + radius * s * Math.sin(t),
          center[2] + radius * zc,
        )
        v.applyMatrix4(camera.projectionMatrix)
        const u = v.x * 0.5 + 0.5
        const w = 0.5 - v.y * 0.5
        lo = [Math.min(lo[0]!, u), Math.min(lo[1]!, w)]
        hi = [Math.max(hi[0]!, u), Math.max(hi[1]!, w)]
      }
      const eps = 1e-6
      expect(
        box[0] <= lo[0]! + eps &&
          box[1] <= lo[1]! + eps &&
          box[2] >= hi[0]! - eps &&
          box[3] >= hi[1]! - eps,
      ).toBe(true)
      // Sampled points never reach the exact tangent, but come within 2 %.
      const slack = Math.max(box[2] - box[0], box[3] - box[1]) * 0.02
      expect(
        lo[0]! - box[0] < slack &&
          box[2] - hi[0]! < slack &&
          lo[1]! - box[1] < slack &&
          box[3] - hi[1]! < slack,
      ).toBe(true)
    }
    expect(checked).toBeGreaterThan(150)
  })

  it("gives up near the camera", () => {
    expect(projectSphere([0, 0, -1], 1, 0.1, 1, 1)).toBeUndefined()
  })

  it("matches the projection matrix's depth", () => {
    const camera = new PerspectiveCamera(70, 1, 0.1, 400)
    camera.updateProjectionMatrix()
    const p = camera.projectionMatrix.elements
    const v = new Vector3(0, 0, -37).applyMatrix4(camera.projectionMatrix)
    expect(depthAt(37, p[10]!, p[14]!)).toBeCloseTo(v.z, 6)
  })
})

describe("Hi-Z", () => {
  it("hides only what is behind every pixel it covers", () => {
    const rand = random(3)
    for (const [width, height] of [
      [64, 48],
      [37, 23],
      [128, 9],
    ] as const) {
      // Blocky depth: a few rectangles at random depths over a far background.
      const depth = new Float32Array(width * height).fill(1)
      for (let r = 0; r < 6; r++) {
        const x0 = Math.floor(rand() * width)
        const y0 = Math.floor(rand() * height)
        const w = 1 + Math.floor(rand() * width * 0.6)
        const h = 1 + Math.floor(rand() * height * 0.6)
        const d = 0.2 + rand() * 0.6
        for (let y = y0; y < Math.min(height, y0 + h); y++)
          for (let x = x0; x < Math.min(width, x0 + w); x++)
            depth[y * width + x] = Math.min(depth[y * width + x]!, d)
      }
      const pyramid = buildHiZ(depth, width, height)
      let hidden = 0
      for (let n = 0; n < 3000; n++) {
        const u = rand()
        const v = rand()
        const box: [number, number, number, number] = [
          u,
          v,
          Math.min(1, u + rand() * 0.3),
          Math.min(1, v + rand() * 0.3),
        ]
        const d = rand()
        if (!hiddenBehind(pyramid, width, height, box, d)) continue
        hidden++
        // Every pixel the box touches is nearer than the sphere.
        for (
          let y = Math.floor(box[1] * height);
          y <= Math.min(height - 1, Math.floor(box[3] * height));
          y++
        )
          for (
            let x = Math.floor(box[0] * width);
            x <= Math.min(width - 1, Math.floor(box[2] * width));
            x++
          )
            expect(depth[y * width + x]!).toBeLessThan(d)
      }
      expect(hidden).toBeGreaterThan(20)
    }
  })
})
