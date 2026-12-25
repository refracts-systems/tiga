// Demo 8: glTF with preload, useGraph, dispose={null}, and pierced props.
// - useLoader.preload warms robot.glb before the demo mounts.
// - useLoader + useGraph(() => gltf().scene) indexes parts by name.
// - Named meshes are rebuilt under <group dispose={null}> so remounting the
//   demo does not dispose the cached geometries (gltfjsx pattern).
// - position-x on the group is a pierced prop (Solid fine-grained).
// - Click a part to select; click away to clear; drag to orbit.
// - "Load a missing file" plants TIGA_E016. Three tries take over a second, too
//   long to keep the old robot on screen: <Loading on={broken()}> shows the
//   fallback at once. For a short load, leave `on` out (see texture.jsx).
import { createEffect, createMemo, createSignal, Errored, For, Loading, onCleanup } from "solid-js"
import { useGraph, useLoader } from "solid-tiga"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { Orbit } from "./extend.jsx"

const base = import.meta.env.BASE_URL
const robotUrl = `${base}models/robot.glb`
useLoader.preload(GLTFLoader, robotUrl)

const [broken, setBroken] = createSignal(false)
const [selected, setSelected] = createSignal()
// ownedWrite: also reset in onCleanup, when the demo closes.
const [hovered, setHovered] = createSignal(undefined, { ownedWrite: true })
const [failure, setFailure] = createSignal()
const [offsetX, setOffsetX] = createSignal(0)

// The <Errored> reset, kept so the panel can load again after a failure.
let retry

const url = () => (broken() ? `${base}models/missing.glb` : robotUrl)

export const id = "model"
export const title = "glTF model"
export const summary =
  "preload + useGraph + dispose={null}: rebuild named meshes from the cache, pierce position-x, click to select."

function Part(props) {
  // Own material copy so highlighting one part does not light the others.
  const material = props.object.material.clone()
  createEffect(
    () => [selected(), hovered()],
    ([chosen, over]) => {
      let glow = 0
      if (props.name === over) glow = 0.25
      if (props.name === chosen) glow = 0.6
      material.emissive.setRGB(glow, glow * 0.6, 0)
    },
  )
  // Match the glTF node's world pose (hierarchy flattened into one group).
  const pose = () => {
    props.object.updateWorldMatrix(true, false)
    const position = props.object.getWorldPosition(props.object.position.clone())
    const quaternion = props.object.getWorldQuaternion(props.object.quaternion.clone())
    const scale = props.object.getWorldScale(props.object.scale.clone())
    return { position, quaternion, scale }
  }
  return (
    <mesh
      name={props.name}
      geometry={props.object.geometry}
      material={material}
      ref={(node) => {
        const { position, quaternion, scale } = pose()
        node.object.position.copy(position)
        node.object.quaternion.copy(quaternion)
        node.object.scale.copy(scale)
      }}
      onClick={() => setSelected(props.name)}
      onPointerMove={() => {
        setHovered(props.name)
        document.body.style.cursor = "pointer"
      }}
      onPointerOut={() => {
        setHovered(undefined)
        document.body.style.cursor = ""
      }}
    />
  )
}

function Robot() {
  const gltf = useLoader(GLTFLoader, url)
  const graph = useGraph(() => gltf().scene)
  // The meshes themselves, not Object.entries(): <For> keeps a row for as long
  // as its item is the same object, and entries() makes new pairs every time.
  const parts = createMemo(() => Object.values(graph().nodes).filter((object) => object.isMesh))

  return (
    <group
      dispose={null}
      position-x={offsetX()}
      position-y={-1.4}
      onPointerMissed={() => setSelected(undefined)}
    >
      <For each={parts()}>{(object) => <Part name={object.name} object={object} />}</For>
    </group>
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
          const message = String(error()?.message ?? error())
          queueMicrotask(() => setFailure(message))
          return null
        }}
      >
        <Loading on={broken()} fallback={<Pending />}>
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
        {hovered() ? ` · hover ${hovered()}` : ""}
      </p>
      <label>
        <span>position-x (pierced)</span>
        <input
          type="range"
          min="-1.5"
          max="1.5"
          step="0.05"
          value={offsetX()}
          onInput={(event) => setOffsetX(Number(event.currentTarget.value))}
        />
        <output>{offsetX().toFixed(2)}</output>
      </label>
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
