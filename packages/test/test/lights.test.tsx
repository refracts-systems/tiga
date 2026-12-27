import { createSignal, flush } from "solid-js"
import { expect, it } from "vitest"
import { renderTest, type RenderTest } from "@solid-tiga/test"

// three updates a light once per frame number, which its own
// requestAnimationFrame loop counts up. renderTest() has to count them too.

const slow = { timeout: 30_000 }
const next: Record<string, (t: RenderTest) => Promise<void>> = {
  "render()": async (t) => void (await t.render()),
  "advance()": async (t) => {
    t.advance(2)
    await t.render()
  },
}

it.each(Object.entries(next))("draws a light that changed, with %s", slow, async (_, draw) => {
  const [light, setLight] = createSignal({ intensity: 0, color: "white" })
  const t = await renderTest(() => (
    <>
      <directionalLight position={[0, 0, 5]} intensity={light().intensity} color={light().color} />
      <mesh>
        <boxGeometry args={[2, 2, 1]} />
        <meshStandardMaterial />
      </mesh>
    </>
  ))
  await t.render()
  expect(t.pixel(0.5, 0.5)[0]).toBe(0)
  setLight({ intensity: 3, color: "white" })
  flush()
  await draw(t)
  expect(t.pixel(0.5, 0.5)[0]).toBeGreaterThan(200)
  setLight({ intensity: 3, color: "blue" })
  flush()
  await draw(t)
  expect(t.pixel(0.5, 0.5)[0]).toBe(0)
  expect(t.pixel(0.5, 0.5)[2]).toBeGreaterThan(200)
  await t.dispose()
})
