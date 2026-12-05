// Demo 1: reactive props. Each control writes a signal; the mesh reads it in
// JSX, so only that one three property changes. Vector3, Euler and Color props
// are mutated with set(), never replaced. "spin" mounts a component whose
// useFrame() writes the rotation signal every frame.
import { createSignal, Show } from "solid-js"
import { useFrame } from "solid-tiga"

const [x, setX] = createSignal(0)
const [turn, setTurn] = createSignal(0.6)
const [size, setSize] = createSignal(1.5)
const [color, setColor] = createSignal("#f2994a")
const [wire, setWire] = createSignal(false)
const [spin, setSpin] = createSignal(false)

export const id = "props"
export const title = "Reactive props"
export const summary =
  "Signals drive a mesh's position, rotation, scale, colour and wireframe. Nothing re-renders: each write sets one three property. Spin writes the rotation from useFrame()."

// Mounted only while spinning: unmounting it unsubscribes its useFrame().
function Spin() {
  useFrame(({ delta }) => setTurn((angle) => (angle + delta) % 6.28))
  return null
}

export function Scene() {
  return (
    <>
      <Show when={spin()}>
        <Spin />
      </Show>
      <mesh position={[x(), 0, 0]} rotation={[turn() / 2, turn(), 0]} scale={size()}>
        <boxGeometry args={[1.6, 1.6, 1.6]} />
        <meshStandardMaterial color={color()} wireframe={wire()} roughness={0.4} />
      </mesh>
    </>
  )
}

function Range(props) {
  return (
    <label>
      <span>{props.label}</span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onInput={(event) => props.onInput(Number(event.currentTarget.value))}
      />
      <output>{props.value.toFixed(2)}</output>
    </label>
  )
}

export function Panel() {
  return (
    <div class="controls">
      <Range label="position.x" min={-3} max={3} step={0.01} value={x()} onInput={setX} />
      <Range label="rotation" min={0} max={6.28} step={0.01} value={turn()} onInput={setTurn} />
      <Range label="scale" min={0.3} max={2.5} step={0.01} value={size()} onInput={setSize} />
      <label>
        <span>color</span>
        <input
          type="color"
          value={color()}
          onInput={(event) => setColor(event.currentTarget.value)}
        />
      </label>
      <label>
        <span>wireframe</span>
        <input
          type="checkbox"
          checked={wire()}
          onChange={(event) => setWire(event.currentTarget.checked)}
        />
      </label>
      <label>
        <span>spin (useFrame)</span>
        <input
          type="checkbox"
          checked={spin()}
          onChange={(event) => setSpin(event.currentTarget.checked)}
        />
      </label>
    </div>
  )
}
