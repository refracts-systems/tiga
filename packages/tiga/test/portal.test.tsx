import { createSignal, flush, Show } from "solid-js"
import { Group, PerspectiveCamera, Scene, type Mesh } from "three"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  clearChangeBatch,
  createFrameLoop,
  createPortal,
  createTigaState,
  observeRootFor,
  render,
  rootOf,
  useFrame,
  useThree,
  withTiga,
  type TigaElement,
} from "solid-tiga"

// createPortal: mount into another Object3D / Scene; inject Scene when needed;
// keep useThree/useFrame from the enclosing canvas. Mount is deferred one
// microtask so universal's render() flush is not inside the effect apply.

let dispose: (() => void) | undefined
let portalScene: Scene | undefined
let seenCamera: unknown
let frames = 0
let injectGroup = new Group()
let sceneTarget = new Scene()
let containerA = new Group()
let containerB = new Group()
let containerOf = (): Group => containerA

beforeEach(() => {
  portalScene = undefined
  seenCamera = undefined
  frames = 0
  injectGroup = new Group()
  sceneTarget = new Scene()
  containerA = new Group()
  containerB = new Group()
  containerOf = () => containerA
})
afterEach(() => {
  dispose?.()
  dispose = undefined
})

const microtask = (): Promise<void> => new Promise((resolve) => queueMicrotask(resolve))

async function settle(): Promise<void> {
  await microtask()
  flush()
}

async function mount(code: () => TigaElement) {
  const scene = new Scene()
  const camera = new PerspectiveCamera()
  const loop = createFrameLoop()
  const tiga = createTigaState({ scene, camera, loop, renderer: () => undefined, dpr: 1 })
  dispose = render(withTiga(tiga.state, code), rootOf(scene))
  flush()
  await settle()
  return { scene, camera, loop, state: tiga.state }
}

function HudMesh() {
  portalScene = useThree().scene
  return (
    <mesh name="hud">
      <boxGeometry />
    </mesh>
  )
}

function InsideMesh() {
  portalScene = useThree().scene
  return (
    <mesh name="inside">
      <boxGeometry />
    </mesh>
  )
}

function MoverMesh() {
  return (
    <mesh name="mover">
      <boxGeometry />
    </mesh>
  )
}

function TempMesh() {
  return (
    <mesh name="temp">
      <boxGeometry />
    </mesh>
  )
}

function FrameMesh() {
  const three = useThree()
  seenCamera = three.camera
  portalScene = three.scene
  useFrame(() => {
    frames++
  })
  return (
    <mesh>
      <boxGeometry />
    </mesh>
  )
}

function InjectHost() {
  createPortal(() => <HudMesh />, injectGroup)
  return null
}

function SceneHost() {
  createPortal(() => <InsideMesh />, sceneTarget)
  return null
}

function ReactiveHost() {
  createPortal(
    () => <MoverMesh />,
    () => containerOf(),
  )
  return null
}

function TempHost() {
  createPortal(() => <TempMesh />, injectGroup)
  return null
}

function FrameHost() {
  createPortal(() => <FrameMesh />, injectGroup)
  return null
}

describe("createPortal", () => {
  it("injects a Scene under a non-Scene container and mounts children there", async () => {
    const { scene } = await mount(() => <InjectHost />)
    expect(portalScene).toBeInstanceOf(Scene)
    expect(portalScene).not.toBe(scene)
    expect(injectGroup.children).toContain(portalScene)
    expect(portalScene!.getObjectByName("hud")).toBeDefined()
    expect((portalScene!.getObjectByName("hud") as Mesh).isMesh).toBe(true)
  })

  it("mounts into a Scene container without injecting another Scene", async () => {
    await mount(() => <SceneHost />)
    expect(portalScene).toBe(sceneTarget)
    expect(sceneTarget.getObjectByName("inside")).toBeDefined()
    expect(sceneTarget.children.some((child) => child instanceof Scene)).toBe(false)
  })

  it("follows a reactive container accessor", async () => {
    const [target, setTarget] = createSignal(containerA)
    containerOf = () => target()
    await mount(() => <ReactiveHost />)
    expect(containerA.children[0]!.getObjectByName("mover")).toBeDefined()
    expect(containerB.children.length).toBe(0)

    setTarget(containerB)
    flush()
    await settle()
    expect(containerA.children.length).toBe(0)
    expect(containerB.children[0]!.getObjectByName("mover")).toBeDefined()
  })

  it("unmounts children and removes an injected Scene", async () => {
    const [shown, setShown] = createSignal(true)
    await mount(() => (
      <Show when={shown()}>
        <TempHost />
      </Show>
    ))
    expect(injectGroup.children.length).toBe(1)
    expect(injectGroup.children[0]!.getObjectByName("temp")).toBeDefined()

    setShown(false)
    flush()
    await settle()
    expect(injectGroup.children.length).toBe(0)
  })

  it("asks a demand loop for a frame at each move, change and removal", async () => {
    const scene = new Scene()
    const loop = createFrameLoop({ mode: "demand" })
    let asked = 0
    const invalidate = loop.invalidate.bind(loop)
    loop.invalidate = (...args) => {
      asked++
      invalidate(...args)
    }
    const asksFor = async (change: () => void): Promise<number> => {
      asked = 0
      clearChangeBatch() // as at the start of a frame
      change()
      flush()
      await settle()
      return asked
    }
    const tiga = createTigaState({
      scene,
      camera: new PerspectiveCamera(),
      loop,
      renderer: () => undefined,
      dpr: 1,
    })
    const [target, setTarget] = createSignal(containerA)
    const [shown, setShown] = createSignal(true)
    const [x, setX] = createSignal(0)
    function Host() {
      createPortal(
        () => (
          <mesh position-x={x()}>
            <boxGeometry />
          </mesh>
        ),
        () => target(),
      )
      return null
    }
    const root = rootOf(scene)
    const stop = observeRootFor(root, loop)
    const mounted = await asksFor(() => {
      dispose = render(
        withTiga(tiga.state, () => (
          <Show when={shown()}>
            <Host />
          </Show>
        )),
        root,
      )
    })
    expect(mounted).toBeGreaterThan(0)
    for (const next of [containerB, containerA, containerB, containerA]) {
      expect(await asksFor(() => setTarget(next))).toBeGreaterThan(0)
      expect(next.children.length).toBe(1)
    }
    expect(await asksFor(() => setX(2))).toBeGreaterThan(0)
    expect(await asksFor(() => setShown(false))).toBeGreaterThan(0)
    expect(containerA.children.length).toBe(0)
    stop()
  })

  it("keeps useThree and useFrame from the enclosing canvas", async () => {
    const { scene, camera, loop } = await mount(() => <FrameHost />)
    expect(seenCamera).toBe(camera)
    expect(portalScene).not.toBe(scene)
    expect(portalScene).toBeInstanceOf(Scene)
    loop.tick(0, () => {})
    expect(frames).toBe(1)
  })
})
