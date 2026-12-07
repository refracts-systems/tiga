// Demo 9: frameloop="demand". The canvas draws only when something changed.
// - Hover and click write signals that feed props (color, scale). Applying a
//   changed prop asks the loop for one frame, with no invalidate().
// - "Spin" writes a rotation signal in useFrame. Each write asks for the next
//   frame, so the loop runs while it spins and stops when it stops. Turning
//   it on needs one invalidate(): the checkbox changes no prop, and a resting
//   loop runs no useFrame to notice.
// - The orbit controls move the camera directly, not through a prop, so they
//   call invalidate() on "change" (see Orbit in ./extend.jsx).
// - The frame counter is DOM only. Showing it through a Tiga prop would ask
//   for a frame on every frame, and the loop would never rest.
import { createEffect, createSignal, For, onCleanup } from "solid-js"
import { useFrame, useThree } from "solid-tiga"
import { Orbit } from "./extend.jsx"

const [mode, setMode] = createSignal("demand")
const [frames, setFrames] = createSignal(0)
const [spin, setSpin] = createSignal(false)
const [angle, setAngle] = createSignal(0)
const [selected, setSelected] = createSignal()
const [hovered, setHovered] = createSignal()

export const id = "demand"
export const title = "Demand mode"
export const summary =
  'frameloop="demand" draws only when a prop changed, a node came or went, or the canvas resized. Leave the scene alone and the frame counter stops.'

/** The Canvas reads this: the only demo that is not "always". */
export const frameloop = mode

const colors = ["#8fb3ff", "#5fd38d", "#f2994a"]

function Counter() {
  useFrame(() => {
    setFrames((count) => count + 1)
  })
  return null
}

function Box(props) {
  const color = () => {
    if (selected() === props.index) return "#ffffff"
    if (hovered() === props.index) return "#ffd27a"
    return colors[props.index]
  }
  return (
    <mesh
      position={[(props.index - 1) * 1.8, 0, 0]}
      rotation={[0.4, angle() * (props.index + 1), 0]}
      scale={selected() === props.index ? 1.2 : 1}
      onClick={(event) => {
        event.stopPropagation()
        setSelected(props.index)
      }}
      onPointerOver={(event) => {
        event.stopPropagation()
        setHovered(props.index)
        document.body.style.cursor = "pointer"
      }}
      onPointerOut={() => {
        if (hovered() === props.index) setHovered(undefined)
        document.body.style.cursor = ""
      }}
    >
      <boxGeometry args={[1.1, 1.1, 1.1]} />
      <meshStandardMaterial color={color()} roughness={0.45} />
    </mesh>
  )
}

function Spinner() {
  const three = useThree()
  createEffect(spin, (on) => {
    if (on) three.invalidate()
  })
  useFrame(({ delta }) => {
    if (spin()) setAngle((value) => value + delta)
  })
  return null
}

export function Scene() {
  onCleanup(() => {
    document.body.style.cursor = ""
    setHovered(undefined)
  })
  return (
    <>
      <Orbit />
      <Counter />
      <Spinner />
      <group onPointerMissed={() => setSelected(undefined)}>
        <For each={[0, 1, 2]}>{(index) => <Box index={index} />}</For>
      </group>
    </>
  )
}

export function Panel() {
  return (
    <div class="controls">
      <p>
        Frames run: <b data-testid="frames">{frames()}</b>
      </p>
      <div class="buttons" role="radiogroup" aria-label="Frame loop">
        <For each={["demand", "always"]}>
          {(name) => (
            <button
              type="button"
              role="radio"
              aria-checked={mode() === name}
              onClick={() => setMode(name)}
            >
              {name}
            </button>
          )}
        </For>
      </div>
      <label>
        <span>spin (useFrame writes a signal)</span>
        <input
          type="checkbox"
          checked={spin()}
          onChange={(event) => setSpin(event.currentTarget.checked)}
        />
      </label>
      <p>
        In demand mode the counter moves only while you hover, click, drag or spin, and for the
        first two seconds after the canvas starts.
      </p>
    </div>
  )
}
