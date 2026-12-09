// The Tiga Stress scene on Dawn: each mode puts the expected objects in the
// scene, the churn mode gives back every geometry it made, and the async mode
// loads through <Loading> and catches the failing chunks in <Errored>.
import { renderTest, type RenderTest } from "@solid-tiga/test"
import { PerspectiveCamera } from "three"
import { describe, expect, it } from "vitest"
// @ts-expect-error -- a .jsx module without types
import { createStress, fails, imperativeAsync, StressLayer } from "../src/world/stress.jsx"

const meshes = (t: RenderTest): number => {
  let n = 0
  t.scene.traverse((o) => {
    if ((o as { isMesh?: boolean }).isMesh) n++
  })
  return n
}

async function frames(t: RenderTest, count: number, wait = 0): Promise<void> {
  for (let i = 0; i < count; i++) {
    t.advance()
    if (wait) await new Promise((r) => setTimeout(r, wait))
  }
}

describe("Tiga Stress scene", { timeout: 60_000 }, () => {
  it("runs the reactive, churn and async modes, JSX and imperative", async () => {
    const stress = createStress()
    const camera = new PerspectiveCamera(60, 1, 0.1, 100)
    const t = await renderTest(() => <StressLayer stress={stress} />, {
      width: 32,
      height: 32,
      camera,
    })
    await t.render()
    const base = t.gpu().geometries

    // Reactive: 500 meshes that move every frame.
    const ids = Array.from({ length: 500 }, (_, i) => i)
    stress.set({ kind: "reactive", items: ids })
    await frames(t, 3)
    expect(meshes(t)).toBe(500)
    const first = t.scene.children.flatMap((c) => c.children)[0]
    expect(stress.updates.length).toBe(3)
    stress.set({ kind: "reactive", items: ids, imperative: true })
    await frames(t, 3)
    expect(meshes(t)).toBe(500)
    expect(first?.parent ?? null).toBeNull()

    // Churn: 200 live, 20 replaced a frame; afterwards every geometry is gone again.
    let next = 0
    const window = Array.from({ length: 200 }, () => next++)
    const step = (): void => {
      window.splice(0, 20)
      for (let i = 0; i < 20; i++) window.push(next++)
      stress.setItems([...window])
    }
    stress.set({ kind: "churn", items: [...window], step })
    await frames(t, 10)
    expect(meshes(t)).toBe(200)
    expect(stress.mounted).toBe(200 + 10 * 20)
    stress.set({ kind: "churn", items: [...window], step, imperative: true })
    await frames(t, 10)
    expect(meshes(t)).toBe(200)
    stress.set({ kind: "off" })
    await frames(t, 2, 5)
    await t.render()
    expect(meshes(t)).toBe(0)
    expect(t.gpu().geometries).toBeLessThanOrEqual(base + 1)

    // Async: 60 chunks behind <Loading>; three of them fail into <Errored>.
    const chunks = Array.from({ length: 60 }, (_, i) => i)
    const failing = chunks.filter(fails).length
    stress.set({ kind: "async", items: chunks })
    for (let i = 0; i < 100 && stress.settled.length + stress.errors < chunks.length; i++)
      await frames(t, 1, 10)
    expect(stress.errors).toBe(failing)
    expect(stress.settled.length).toBe(chunks.length - failing)
    expect(meshes(t)).toBe(chunks.length)

    stress.set({ kind: "off" })
    await frames(t, 2, 5)
    const plain = await imperativeAsync(stress.group, chunks, stress.center)
    expect(plain.errors).toBe(failing)
    expect(plain.settled.length).toBe(chunks.length - failing)
    plain.clear()
    expect(meshes(t)).toBe(0)
    await t.dispose()
  })
})
