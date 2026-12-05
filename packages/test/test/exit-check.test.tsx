import { readFileSync } from "node:fs"
import { createEffect, createSignal, flush, Loading } from "solid-js"
import {
  extend,
  useFrame,
  useLoader,
  useThree,
  type ExtendedElements,
  type ThreeEvent,
} from "solid-tiga"
import type { Mesh, MeshStandardMaterial } from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { describe, expect, it } from "vitest"
import { renderTest, type RenderTest } from "@solid-tiga/test"

// Phase 2 exit check (docs/roadmap.md): "a glTF model with orbit controls and
// click-to-select, using only Tiga's API". The scene below uses nothing but
// Tiga JSX, useLoader(), extend(), useFrame(), useThree() and pointer events;
// renderTest() draws it on Dawn and the assertions read pixels.
//
// Node has no DOM, so the controls listen to a stub element (three's
// OrbitControls.dispose() throws when it was never connected), and the test
// turns the camera with the controls' own rotateLeft(), letting
// controls.update() run in useFrame as a drag would.

extend({ OrbitControls })

declare module "solid-tiga" {
  interface TigaElements extends ExtendedElements<{ OrbitControls: typeof OrbitControls }> {}
}

const robot = `data:model/gltf-binary;base64,${readFileSync(
  new URL("../../../examples/demos/public/models/robot.glb", import.meta.url),
).toString("base64")}`

const [selected, setSelected] = createSignal<string>()
let controls: OrbitControls | undefined
const listeners = { addEventListener() {}, removeEventListener() {} }
const element = { ...listeners, style: {}, ownerDocument: listeners } as unknown as HTMLElement

function Orbit() {
  const { camera } = useThree()
  useFrame(() => controls?.update())
  return <orbitControls args={[camera, element]} ref={(node) => (controls = node.object)} />
}

function Robot() {
  const gltf = useLoader(GLTFLoader, robot)
  // Light the selected part orange. Parts share materials in the file, so
  // each mesh gets its own copy first.
  createEffect(
    () => [gltf().scene, selected()] as const,
    ([scene, name]) => {
      scene.traverse((object) => {
        const mesh = object as Mesh
        if (!mesh.isMesh) return
        if (!mesh.userData["own"]) {
          mesh.material = (mesh.material as MeshStandardMaterial).clone()
          mesh.userData["own"] = true
        }
        ;(mesh.material as MeshStandardMaterial).emissive.set(mesh.name === name ? 0xff8800 : 0)
      })
    },
  )
  return (
    <primitive
      object={gltf().scene}
      position={[0, -1.25, 0]}
      onClick={(event: ThreeEvent) => setSelected(event.object.name)}
      onPointerMissed={() => setSelected(undefined)}
    />
  )
}

/** Run frames until the model is in the scene: the load is a real fetch of a data: URL. */
async function loaded(t: RenderTest): Promise<void> {
  for (let i = 0; i < 200 && !t.scene.getObjectByName("body"); i++) {
    t.advance()
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  flush()
  expect(t.scene.getObjectByName("body")).toBeDefined()
}

describe("Phase 2 exit check", { timeout: 30_000 }, () => {
  it("loads a glTF model, orbits it, and selects the part under a click", async () => {
    const t = await renderTest(
      () => (
        <>
          <ambientLight intensity={0.6} />
          <directionalLight position={[2, 3, 5]} intensity={2} />
          <Orbit />
          <Loading fallback={null}>
            <Robot />
          </Loading>
        </>
      ),
      { width: 96, height: 96 },
    )
    await loaded(t)
    await t.render()
    const plain = t.pixel(0.5, 0.5)

    // Click the middle: the body is selected and turns orange.
    t.click()
    expect(selected()).toBe("body")
    await t.render()
    const lit = t.pixel(0.5, 0.5)
    expect(lit[0]).toBeGreaterThan(plain[0] + 80)

    // A drag is not a click: the selection stays.
    t.pointer("down", 0.5, 0.5)
    t.pointer("move", 0.8, 0.5)
    t.pointer("up", 0.8, 0.5)
    expect(selected()).toBe("body")

    // Orbit a quarter turn. From the side, an arm is in front of the body.
    controls?.rotateLeft(Math.PI / 2)
    t.advance()
    t.click()
    expect(selected()).toMatch(/^(left|right)-arm$/)

    // A click on empty space clears the selection, and the orange goes.
    t.click(0.03, 0.03)
    expect(selected()).toBeUndefined()
    await t.render()
    expect(t.pixel(0.5, 0.5)[0]).toBeLessThan(lit[0] - 80)

    await t.dispose()
  })
})
