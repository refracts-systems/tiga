import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { createEffect, createSignal, flush, Loading } from "solid-js"
import {
  createPortal,
  extend,
  useFrame,
  useGraph,
  useLoader,
  useThree,
  type ExtendedElements,
  type ThreeEvent,
} from "solid-tiga"
import { Group, type Mesh, type MeshStandardMaterial } from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { describe, expect, it } from "vitest"
import { renderTest, type RenderTest } from "@solid-tiga/test"

// R3F parity exit check (docs/roadmap.md Phase 2.5): a typical R3F scene —
// lights, shadows, glTF, orbit, hover and click — ported to Tiga. Lines that
// had to change are listed in docs/r3f-port.md.

extend({ OrbitControls })

declare module "solid-tiga" {
  interface TigaElements extends ExtendedElements<{ OrbitControls: typeof OrbitControls }> {}
}

const root = fileURLToPath(new URL("../../../", import.meta.url))
const portDoc = readFileSync(`${root}docs/r3f-port.md`, "utf8")

const robot = `data:model/gltf-binary;base64,${readFileSync(
  new URL("../../../examples/demos/public/models/robot.glb", import.meta.url),
).toString("base64")}`

const [selected, setSelected] = createSignal<string>()
const [hovered, setHovered] = createSignal<string>()
let controls: OrbitControls | undefined
const listeners = { addEventListener() {}, removeEventListener() {} }
const element = { ...listeners, style: {}, ownerDocument: listeners } as unknown as HTMLElement
const markerHost = new Group()

function Orbit() {
  const { camera } = useThree()
  useFrame(() => controls?.update())
  return <orbitControls args={[camera, element]} ref={(node) => (controls = node.object)} />
}

function Marker() {
  createPortal(
    () => (
      <mesh name="portal-marker" position={[0, 2.2, 0]}>
        <boxGeometry args={[0.15, 0.15, 0.15]} />
        <meshBasicMaterial color="cyan" />
      </mesh>
    ),
    markerHost,
  )
  return null
}

function Robot() {
  const gltf = useLoader(GLTFLoader, robot)
  const graph = useGraph(() => gltf().scene)
  createEffect(
    () => [graph(), selected(), hovered()] as const,
    ([g, name, over]) => {
      for (const object of Object.values(g.nodes)) {
        const mesh = object as Mesh
        if (!mesh.isMesh) continue
        if (!mesh.userData["own"]) {
          mesh.material = (mesh.material as MeshStandardMaterial).clone()
          mesh.userData["own"] = true
          mesh.castShadow = true
          mesh.receiveShadow = true
        }
        let glow = 0
        if (mesh.name === over) glow = 0.25
        if (mesh.name === name) glow = 0.8
        ;(mesh.material as MeshStandardMaterial).emissive.setRGB(glow, glow * 0.5, 0)
      }
    },
  )
  return (
    <group dispose={null} position-x={0}>
      <primitive
        object={gltf().scene}
        position={[0, -1.25, 0]}
        onClick={(event: ThreeEvent) => setSelected(event.object.name)}
        onPointerMissed={() => setSelected(undefined)}
        onPointerMove={(event: ThreeEvent) => setHovered(event.object.name)}
        onPointerOut={() => setHovered(undefined)}
      />
    </group>
  )
}

async function loaded(t: RenderTest): Promise<void> {
  for (let i = 0; i < 200 && !t.scene.getObjectByName("body"); i++) {
    t.advance()
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  flush()
  expect(t.scene.getObjectByName("body")).toBeDefined()
}

describe("R3F parity exit check", { timeout: 30_000 }, () => {
  it("lists every R3F line that had to change", () => {
    expect(portDoc).toContain("# R3F → Tiga port checklist")
    expect(portDoc).toContain("`useFrame((state, delta)")
    expect(portDoc).toContain("node.object")
    expect(portDoc).toContain("<Loading")
    expect(portDoc).toContain("createPortal(() =>")
    expect(portDoc).toContain("gltf().scene")
  })

  it("loads a shadowed glTF, orbits, hovers, selects, and portals a marker", async () => {
    markerHost.removeFromParent()
    const t = await renderTest(
      () => (
        <>
          <ambientLight intensity={0.4} />
          <directionalLight position={[2, 4, 3]} intensity={2} castShadow={true} />
          <Orbit />
          <Marker />
          <Loading fallback={null}>
            <Robot />
          </Loading>
        </>
      ),
      { width: 96, height: 96 },
    )
    t.scene.add(markerHost)
    t.renderer.shadowMap.enabled = true
    // createPortal mounts on a microtask (render() must not flush inside the effect).
    await new Promise<void>((resolve) => queueMicrotask(() => resolve()))
    flush()
    await loaded(t)
    await t.render()
    const plain = t.pixel(0.5, 0.5)

    expect(markerHost.parent).toBe(t.scene)
    expect(markerHost.getObjectByName("portal-marker")).toBeDefined()
    expect(t.renderer.shadowMap.enabled).toBe(true)
    expect((t.scene.getObjectByName("body") as Mesh).castShadow).toBe(true)

    t.pointer("move", 0.5, 0.5)
    expect(hovered()).toBe("body")
    t.click()
    expect(selected()).toBe("body")
    await t.render()
    const lit = t.pixel(0.5, 0.5)
    expect(lit[0]).toBeGreaterThan(plain[0] + 80)

    t.pointer("down", 0.5, 0.5)
    t.pointer("move", 0.8, 0.5)
    t.pointer("up", 0.8, 0.5)
    expect(selected()).toBe("body")

    controls?.rotateLeft(Math.PI / 2)
    t.advance()
    t.click()
    expect(selected()).toMatch(/^(left|right)-arm$/)

    t.click(0.03, 0.03)
    expect(selected()).toBeUndefined()
    await t.render()
    expect(t.pixel(0.5, 0.5)[0]).toBeLessThan(lit[0] - 80)

    await t.dispose()
  })
})
