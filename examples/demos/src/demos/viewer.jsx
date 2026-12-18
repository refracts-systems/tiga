// Demo 14: a product viewer written the way an R3F user would, on the demand
// default. It is the field test for frameloop="demand": each toggle is one
// habit from R3F code, and the frame counter shows whether the canvas rests.
// - Model: useLoader + useGraph, click a part to turn it. The handler writes
//   e.object.rotation directly, no prop, no invalidate(): Tiga asks for a
//   frame after any handler runs.
// - Orbit (naive): useFrame(() => controls.update()) with damping, as in most
//   three.js examples. The default autoInvalidate keeps the loop awake for as
//   long as it is mounted. Orbit (demand) asks for frames from "change".
// - Floor texture: new TextureLoader().load(url), outside useLoader. The image
//   lands after the first frame, and nothing Tiga sees changes.
// - Pulse: a TSL material driven by the `time` node. three advances `time`
//   only on frames that are drawn, so it holds still while the loop rests.
import { createSignal, onCleanup, Show } from "solid-js"
import { useFrame, useGraph, useLoader, useThree } from "solid-tiga"
import { TextureLoader, RepeatWrapping, SRGBColorSpace } from "three"
import { color, mix, sin, time } from "three/tsl"
import { MeshStandardNodeMaterial } from "three/webgpu"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { Orbit } from "./extend.jsx"

const base = import.meta.env.BASE_URL

export const id = "viewer"
export const title = "Viewer (demand)"
export const summary =
  "A product viewer on the demand default, written with R3F habits. Each toggle adds one habit; the frame counter shows whether the canvas rests."
// The default frameloop: the demos' viewport otherwise runs "always".
export const canvas = () => ({ frameloop: "demand" })

const [frames, setFrames] = createSignal(0)
const [orbit, setOrbit] = createSignal("demand")
const [floor, setFloor] = createSignal(true)
const [pulse, setPulse] = createSignal(false)

function Counter() {
  useFrame(() => setFrames((n) => n + 1), { autoInvalidate: false })
  return null
}

function Robot() {
  const gltf = useLoader(GLTFLoader, `${base}models/robot.glb`)
  const graph = useGraph(() => gltf().scene)
  return (
    <primitive
      object={gltf().scene}
      dispose={null}
      position={[0, -0.9, 0]}
      onClick={(event) => {
        event.stopPropagation()
        // A direct write: no prop sees it.
        event.object.rotation.y += Math.PI / 6
      }}
      ref={() => void graph()}
    />
  )
}

/** The usual three.js example: update() every frame, damping on. */
function NaiveOrbit() {
  const three = useThree()
  const controls = new OrbitControls(three.camera)
  controls.enableDamping = true
  useFrame(() => {
    const element = three.renderer?.domElement
    if (!controls.domElement && element) controls.connect(element)
    controls.update()
  })
  onCleanup(() => controls.dispose())
  return null
}

function Floor() {
  // Outside useLoader: the image arrives on its own time.
  const map = new TextureLoader().load(`${base}textures/checker.svg`)
  map.wrapS = map.wrapT = RepeatWrapping
  map.repeat.set(6, 6)
  map.colorSpace = SRGBColorSpace
  onCleanup(() => map.dispose())
  return (
    <mesh rotation-x={-Math.PI / 2} position-y={-0.9} receiveShadow>
      <planeGeometry args={[8, 8]} />
      <meshStandardMaterial map={map} />
    </mesh>
  )
}

function Pulse() {
  const material = new MeshStandardNodeMaterial()
  material.colorNode = mix(color("#2d6cdf"), color("#f2994a"), sin(time.mul(2)).mul(0.5).add(0.5))
  onCleanup(() => material.dispose())
  return (
    <mesh position={[1.6, 0, 0]} material={material}>
      <sphereGeometry args={[0.4, 32, 16]} />
    </mesh>
  )
}

export function Scene() {
  return (
    <>
      <Counter />
      <Robot />
      <Show when={orbit() === "demand"}>
        <Orbit />
      </Show>
      <Show when={orbit() === "naive"}>
        <NaiveOrbit />
      </Show>
      <Show when={floor()}>
        <Floor />
      </Show>
      <Show when={pulse()}>
        <Pulse />
      </Show>
    </>
  )
}

export function Panel() {
  return (
    <>
      <p>
        Frames drawn: <strong>{frames()}</strong>
      </p>
      <fieldset>
        <legend>Orbit</legend>
        <label>
          <input
            type="radio"
            name="orbit"
            checked={orbit() === "demand"}
            onChange={() => setOrbit("demand")}
          />{" "}
          demand (asks on "change")
        </label>
        <label>
          <input
            type="radio"
            name="orbit"
            checked={orbit() === "naive"}
            onChange={() => setOrbit("naive")}
          />{" "}
          naive (update() every frame)
        </label>
      </fieldset>
      <label>
        <input
          type="checkbox"
          checked={floor()}
          onChange={(e) => setFloor(e.currentTarget.checked)}
        />{" "}
        Floor with TextureLoader().load()
      </label>
      <label>
        <input
          type="checkbox"
          checked={pulse()}
          onChange={(e) => setPulse(e.currentTarget.checked)}
        />{" "}
        Pulse (TSL time)
      </label>
      <p>Click a robot part to turn it.</p>
    </>
  )
}
