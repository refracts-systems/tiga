import { flush } from "solid-js"
import { PerspectiveCamera } from "three"
import { expect, it } from "vitest"
import { renderTest, type RenderTest } from "@solid-tiga/test"
import { Flock } from "../src/Flock.tsx"
import { counters, setBirds, setFlying } from "../src/state.ts"

// The example reads three internals (backend.device and backend.get()) and an
// unstable module of TypeGPU Kit. This notices when either changes.

const picture = (t: RenderTest): string => {
  const pixels: string[] = []
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) pixels.push(t.pixel((x + 0.5) / 32, (y + 0.5) / 32).join())
  }
  return pixels.join(" ")
}

it("moves birds with TypeGPU Kit in the buffers Tiga draws", { timeout: 60_000 }, async () => {
  setBirds(1000)
  const camera = new PerspectiveCamera(50, 1, 0.1, 100)
  camera.position.set(0, 6, 19)
  const t = await renderTest(
    () => (
      <>
        <ambientLight intensity={3} />
        <Flock />
      </>
    ),
    { camera },
  )
  try {
    await t.render()
    const before = picture(t)
    expect(new Set(before.split(" ")).size).toBeGreaterThan(1)

    // The simulation compiles in the background, then steps with each frame.
    await expect.poll(() => (t.advance(), counters.steps), { timeout: 30_000 }).toBeGreaterThan(0)
    t.advance(20)
    await t.render()
    const after = picture(t)
    expect(after).not.toBe(before)
    // Still birds, not NaN positions that draw nothing.
    expect(new Set(after.split(" ")).size).toBeGreaterThan(1)

    setFlying(false)
    flush()
    const steps = counters.steps
    t.advance(5)
    expect(counters.steps).toBe(steps)
  } finally {
    await t.dispose()
  }
})
