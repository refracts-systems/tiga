import { createSignal } from "solid-js"
import { T, type TigaElement } from "solid-tiga"
import { color, sin, uniform, uv, vec3 } from "three/tsl"
import { MeshBasicNodeMaterial, type Node } from "three/webgpu"
import { expect, it } from "vitest"
import { renderTest } from "@solid-tiga/test"

// three keys a compiled material by its props, and every object counts the
// same, so it does not see one TSL node replaced by another.

const red = [255, 0, 0, 255]
const green = [0, 255, 0, 255]
const blue = [0, 0, 255, 255]

it("draws a TSL node that replaced another", { timeout: 60_000 }, async () => {
  const [node, setNode] = createSignal<Node<"color"> | Node<"vec3">>(color("red"))
  const t = await renderTest(
    () =>
      (
        <mesh>
          <boxGeometry />
          <T is={MeshBasicNodeMaterial} colorNode={node()} />
        </mesh>
      ) as TigaElement,
  )
  await t.render()
  expect(t.pixel(0.5, 0.5)).toEqual(red)
  const { programs } = t.gpu()

  setNode(color("blue"))
  await t.render()
  expect(t.pixel(0.5, 0.5)).toEqual(blue)

  setNode(vec3(0, 1, 0).mul(sin(uv().x).add(2)))
  await t.render()
  expect(t.pixel(0.5, 0.5)).toEqual(green)

  // The replaced materials' programs are released.
  expect(t.gpu().programs).toBe(programs)
  await t.dispose()
})

it("compiles again only when the node is another one", async () => {
  const shared = uniform(1)
  const [node, setNode] = createSignal<Node<"float">>(shared, { equals: false })
  const [opacity, setOpacity] = createSignal(1)
  let material: MeshBasicNodeMaterial | undefined
  const t = await renderTest(
    () =>
      (
        <mesh>
          <boxGeometry />
          <T
            is={MeshBasicNodeMaterial}
            ref={(made) => (material = made.object)}
            opacityNode={node()}
            opacity={opacity()}
          />
        </mesh>
      ) as TigaElement,
  )
  await t.render()
  const version = material!.version

  setNode(shared)
  setOpacity(0.5)
  await t.render()
  expect(material!.version).toBe(version)

  setNode(uniform(0.5))
  await t.render()
  expect(material!.version).toBe(version + 1)
  await t.dispose()
})
