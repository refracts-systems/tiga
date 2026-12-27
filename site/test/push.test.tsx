import { createSignal } from "solid-js"
import { renderTest } from "@solid-tiga/test"
import { expect, test } from "vitest"

function Block() {
  const [warm, setWarm] = createSignal(false)
  return (
    <mesh onClick={() => setWarm(true)}>
      <boxGeometry args={[2, 2, 2]} />
      <meshBasicMaterial color={warm() ? "red" : "blue"} />
    </mesh>
  )
}

test("a click makes the block red", async () => {
  const t = await renderTest(() => <Block />)
  await t.render()
  expect(t.pixel(0.5, 0.5)).toEqual([0, 0, 255, 255])

  t.click(0.5, 0.5)
  await t.render()
  expect(t.pixel(0.5, 0.5)).toEqual([255, 0, 0, 255])

  await t.dispose()
})
