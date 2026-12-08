// Demo: createPortal mounts JSX into another Object3D.
// - Two pedestal groups sit in the scene; a spinning torus is rendered into
//   whichever one is selected via createPortal(children, container).
// - Non-Scene containers get an injected Scene so useThree().scene inside the
//   portal is still a Scene. Swap the target with the panel — the portal
//   follows the accessor.
// - Click the torus; the panel shows the portal scene id (not the root scene).
// - Changing the container unmounts and remounts the portal tree, so spin angle
//   lives outside Torus and is restored on each mount.
import { createSignal, onSettled } from "solid-js"
import { createPortal, extend, useFrame, useThree } from "solid-tiga"
import { CylinderGeometry, Group, TorusKnotGeometry } from "three"

extend({ CylinderGeometry, TorusKnotGeometry })

const [side, setSide] = createSignal("left")
const [clicks, setClicks] = createSignal(0)
const [portalSceneId, setPortalSceneId] = createSignal("")
/** Survives portal remounts when the target pedestal changes. */
let spinY = 0

const left = new Group()
left.position.set(-1.4, 0, 0)
const right = new Group()
right.position.set(1.4, 0, 0)

export const id = "portal"
export const title = "createPortal"
export const summary =
  "createPortal(() => <mesh />, container) mounts into another Object3D. Switch left/right pedestals; the torus moves with the accessor."

function Torus() {
  const three = useThree()
  let mesh
  onSettled(() => {
    setPortalSceneId(three.scene.uuid.slice(0, 8))
  })
  useFrame(({ delta }) => {
    if (!mesh) return
    spinY += delta
    mesh.rotation.y = spinY
  })
  return (
    <mesh
      ref={(node) => {
        mesh = node.object
        mesh.rotation.y = spinY
      }}
      position={[0, 0.9, 0]}
      onClick={() => setClicks((n) => n + 1)}
    >
      <torusKnotGeometry args={[0.35, 0.12, 96, 16]} />
      <meshStandardMaterial color="#56ccf2" metalness={0.35} roughness={0.35} />
    </mesh>
  )
}

function Pedestal(props) {
  const active = () => props.host === (side() === "left" ? left : right)
  return (
    <primitive object={props.host}>
      <mesh position={[0, 0.15, 0]} receiveShadow>
        <cylinderGeometry args={[0.55, 0.65, 0.3, 24]} />
        <meshStandardMaterial color={active() ? "#3d4454" : "#2a2e38"} />
      </mesh>
      <mesh position={[0, 0.02, 0]} receiveShadow>
        <cylinderGeometry args={[0.75, 0.8, 0.08, 24]} />
        <meshStandardMaterial color="#1e222b" />
      </mesh>
    </primitive>
  )
}

function Portaled() {
  createPortal(
    () => <Torus />,
    () => (side() === "left" ? left : right),
  )
  return null
}

export function Scene() {
  return (
    <>
      <Pedestal host={left} />
      <Pedestal host={right} />
      <Portaled />
    </>
  )
}

export function Panel() {
  return (
    <div class="controls">
      <p>
        Target: <b data-testid="side">{side()}</b>
        {" · "}
        clicks: <b data-testid="clicks">{clicks()}</b>
      </p>
      <p>
        Portal <code>useThree().scene</code>:{" "}
        <b data-testid="portal-scene">{portalSceneId() || "—"}</b>
      </p>
      <p>Injected under the pedestal, not the root canvas scene.</p>
      <div class="buttons" role="radiogroup" aria-label="Pedestal">
        <button
          type="button"
          role="radio"
          aria-checked={side() === "left"}
          onClick={() => setSide("left")}
        >
          Left
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={side() === "right"}
          onClick={() => setSide("right")}
        >
          Right
        </button>
      </div>
    </div>
  )
}
