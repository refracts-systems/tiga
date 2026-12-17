// Demo 6: classes and objects from outside the catalogue.
// - extend() registers OrbitControls and CanvasTexture as <orbitControls> and
//   <canvasTexture>. The controls are not an Object3D and attach nowhere:
//   Tiga holds them and disposes them (removing their listeners) on unmount.
// - <primitive> shows models built here in plain three. Switching the model
//   moves the primitive's props and its JSX child to the new object. Tiga
//   never disposes a primitive's object, so this demo disposes its own.
// - attach as a path puts the label texture at material.map and restores the
//   old map when it goes; attach as a function puts the beacon on a node
//   inside the model.
import { createSignal, For, onCleanup, Show } from "solid-js"
import { extend, useFrame, useThree } from "solid-tiga"
import { homeCamera } from "../viewport.jsx"
import {
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  SRGBColorSpace,
} from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"

extend({ OrbitControls, CanvasTexture })

const modelNames = ["tower", "arch"]
const [model, setModel] = createSignal("tower")
const [orbit, setOrbit] = createSignal(true)
const [label, setLabel] = createSignal(true)

export const id = "extend"
export const title = "Extend & primitive"
export const summary =
  "extend() adds OrbitControls and CanvasTexture. <primitive> shows models built outside JSX; attach paths and attach functions place children inside them."

/** An empty node the beacon goes on. */
function topNode(y) {
  const node = new Object3D()
  node.name = "top"
  node.position.y = y
  return node
}

/** Two small models in plain three, each with an empty "top" node for the beacon. */
function buildModels() {
  const stone = new MeshStandardMaterial({ color: "#8fb3ff", roughness: 0.55 })
  const block = (width, height, depth, x, y) => {
    const mesh = new Mesh(new BoxGeometry(width, height, depth), stone)
    mesh.position.set(x, y, 0)
    return mesh
  }

  const tower = new Group()
  tower.add(block(1.2, 0.6, 1.2, 0, 0.3), block(0.9, 0.6, 0.9, 0, 0.9))
  tower.add(block(0.6, 0.6, 0.6, 0, 1.5), topNode(2.1))

  const arch = new Group()
  const pillar = new CylinderGeometry(0.18, 0.22, 1.6, 20)
  for (const x of [-0.6, 0.6]) {
    const mesh = new Mesh(pillar, stone)
    mesh.position.set(x, 0.8, 0)
    arch.add(mesh)
  }
  arch.add(block(1.7, 0.3, 0.5, 0, 1.75), topNode(2.2))

  return {
    models: { tower, arch },
    dispose() {
      const geometries = new Set()
      for (const group of [tower, arch]) {
        group.traverse((object) => object.geometry && geometries.add(object.geometry))
      }
      for (const geometry of geometries) geometry.dispose()
      stone.dispose()
    },
  }
}

/** A canvas with text on it, for the label texture. */
function drawLabel() {
  const canvas = document.createElement("canvas")
  canvas.width = 256
  canvas.height = 256
  const context = canvas.getContext("2d")
  context.fillStyle = "#f2994a"
  context.fillRect(0, 0, 256, 256)
  context.fillStyle = "#14161c"
  context.font = "bold 72px system-ui, sans-serif"
  context.textAlign = "center"
  context.textBaseline = "middle"
  context.fillText("tiga", 128, 128)
  return canvas
}

/** attach as a function: put the beacon on the model's "top" node. */
function onTop(parent, beacon) {
  const top = parent.getObjectByName("top")
  top.add(beacon)
  return () => top.remove(beacon)
}

// The controls move the shared camera; put it home when they go.
export function Orbit() {
  const three = useThree()
  const camera = three.camera
  let controls
  // The renderer and its canvas exist only after <Canvas> has set up WebGPU,
  // so the controls connect on the first frame that has them. Read
  // three.renderer there: it is a getter, so destructuring it early gets undefined.
  // autoInvalidate: false, because the "change" listener below asks for frames
  // only while the camera moves; otherwise this would keep a demand loop awake.
  useFrame(
    () => {
      const element = three.renderer?.domElement
      if (!controls.domElement && element) controls.connect(element)
      controls.update()
    },
    { autoInvalidate: false },
  )
  // Home, not the pose at mount: switching from one Orbit demo to another
  // can mount this one while the last one still has the camera turned.
  onCleanup(() => homeCamera(camera))
  return (
    <orbitControls
      args={[camera]}
      enableDamping
      ref={(node) => {
        controls = node.object
        // The controls move the camera directly, which no prop sees. In
        // frameloop="demand", ask for a frame on every move (damping included).
        controls.addEventListener("change", () => three.invalidate())
      }}
    />
  )
}

export function Scene() {
  const built = buildModels()
  onCleanup(() => built.dispose())
  const labelCanvas = drawLabel()

  return (
    <>
      <Show when={orbit()}>
        <Orbit />
      </Show>
      <primitive object={built.models[model()]} position={[-1.4, -1.1, 0]}>
        <mesh attach={onTop}>
          <sphereGeometry args={[0.2, 24, 16]} />
          <meshBasicMaterial color="#5fd38d" />
        </mesh>
      </primitive>
      <mesh position={[1.5, 0, 0]} rotation={[0.35, -0.5, 0]}>
        <boxGeometry args={[1.5, 1.5, 1.5]} />
        <meshStandardMaterial color="#ffffff" roughness={0.45} />
        <Show when={label()}>
          <canvasTexture args={[labelCanvas]} attach="material.map" colorSpace={SRGBColorSpace} />
        </Show>
      </mesh>
    </>
  )
}

export function Panel() {
  return (
    <div class="controls">
      <div class="buttons" role="radiogroup" aria-label="Model">
        <For each={modelNames}>
          {(name) => (
            <button
              type="button"
              role="radio"
              aria-checked={model() === name}
              onClick={() => setModel(name)}
            >
              {name}
            </button>
          )}
        </For>
      </div>
      <label>
        <span>orbit controls (drag)</span>
        <input
          type="checkbox"
          checked={orbit()}
          onChange={(event) => setOrbit(event.currentTarget.checked)}
        />
      </label>
      <label>
        <span>label texture (material.map)</span>
        <input
          type="checkbox"
          checked={label()}
          onChange={(event) => setLabel(event.currentTarget.checked)}
        />
      </label>
      <p>
        The green beacon is a JSX child of the primitive. Switch the model and it moves to the new
        model's top node.
      </p>
    </div>
  )
}
