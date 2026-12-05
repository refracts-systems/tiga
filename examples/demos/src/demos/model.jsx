// Demo 8: a glTF model through useLoader(), with orbit controls and
// click-to-select: the Phase 2 exit check, by hand.
// - useLoader(GLTFLoader, url) is pending until the file arrives, so
//   <Loading> shows a wireframe stand-in; a file that fails every retry
//   throws TIGA_E016 to <Errored>, which reports it in the panel.
// - <primitive> shows the loaded scene. Its onClick receives the mesh the ray
//   hit (event.object), so one handler selects any part of the model.
// - onPointerMissed on the primitive clears the selection; an orbit drag is
//   not a click.
import { createEffect, createSignal, Errored, Loading, onCleanup } from "solid-js"
import { useLoader } from "solid-tiga"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { Orbit } from "./extend.jsx"

const base = import.meta.env.BASE_URL
const [broken, setBroken] = createSignal(false)
const [selected, setSelected] = createSignal()
const [hovered, setHovered] = createSignal()
const [failure, setFailure] = createSignal()

// The <Errored> reset, kept so the panel can load again after a failure.
let retry

const url = () => `${base}models/${broken() ? "missing.glb" : "robot.glb"}`

export const id = "model"
export const title = "glTF model"
export const summary =
  "useLoader() loads a glTF file once and shares it; <primitive> shows it. Click a part to select it, click away to clear, drag to orbit."

function Robot() {
  const gltf = useLoader(GLTFLoader, url)
  // Parts share materials in the file. Give each mesh its own copy, so
  // highlighting one part does not light up the others.
  createEffect(
    () => gltf().scene,
    (scene) => {
      scene.traverse((object) => {
        if (object.isMesh && !object.userData.ownMaterial) {
          object.material = object.material.clone()
          object.userData.ownMaterial = true
        }
      })
    },
  )
  createEffect(
    () => [gltf().scene, selected(), hovered()],
    ([scene, chosen, over]) => {
      scene.traverse((object) => {
        if (!object.isMesh) return
        let glow = 0
        if (object.name === over) glow = 0.25
        if (object.name === chosen) glow = 0.6
        object.material.emissive.setRGB(glow, glow * 0.6, 0)
      })
    },
  )
  return (
    <primitive
      object={gltf().scene}
      position={[0, -1.4, 0]}
      onClick={(event) => setSelected(event.object.name)}
      onPointerMissed={() => setSelected(undefined)}
      onPointerMove={(event) => {
        setHovered(event.object.name)
        document.body.style.cursor = "pointer"
      }}
      onPointerOut={() => {
        setHovered(undefined)
        document.body.style.cursor = ""
      }}
    />
  )
}

function Pending() {
  return (
    <mesh>
      <boxGeometry args={[1.2, 2.6, 0.8]} />
      <meshBasicMaterial color="#5b6170" wireframe />
    </mesh>
  )
}

export function Scene() {
  onCleanup(() => {
    document.body.style.cursor = ""
    setHovered(undefined)
  })
  return (
    <>
      <Orbit />
      <Errored
        fallback={(error, reset) => {
          retry = reset
          // The fallback renders in an owned scope, where Solid 2 forbids
          // signal writes; report the error to the panel a microtask later.
          const message = String(error()?.message ?? error())
          queueMicrotask(() => setFailure(message))
          return null
        }}
      >
        <Loading fallback={<Pending />}>
          <Robot />
        </Loading>
      </Errored>
    </>
  )
}

export function Panel() {
  return (
    <div class="controls">
      <p>
        Selected: <b data-testid="selected">{selected() ?? "nothing"}</b>
      </p>
      <label>
        <span>load a missing file</span>
        <input
          type="checkbox"
          checked={broken()}
          onChange={(event) => {
            setFailure(undefined)
            setSelected(undefined)
            setBroken(event.currentTarget.checked)
            retry?.()
            retry = undefined
          }}
        />
      </label>
      {failure() ? <p class="failure">{failure()}</p> : null}
    </div>
  )
}
