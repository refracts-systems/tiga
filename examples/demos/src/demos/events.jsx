// Demo 7: pointer events. Nine boxes in a group.
// - Hover: each box's onPointerOver and onPointerOut light it up. They call
//   stopPropagation(), so only the box in front lights, not the ones behind.
// - Click to select: one onClick on the group. It bubbles up from the box the
//   ray hit, so event.object is that box and event.eventObject the group.
// - Click empty space: the group's onPointerMissed clears the selection.
// - Orbit controls stay on: a drag moves the camera and selects nothing.
import { createSignal, For, onCleanup } from "solid-js"
import { Orbit } from "./extend.jsx"

const cells = [-1, 0, 1].flatMap((row) => [-1, 0, 1].map((column) => ({ row, column })))
const nameOf = (cell) => `box ${cell.row + 2}-${cell.column + 2}`

const [selected, setSelected] = createSignal()
// ownedWrite: also reset in onCleanup, when the demo closes.
const [hovered, setHovered] = createSignal(undefined, { ownedWrite: true })
const [log, setLog] = createSignal([])

const record = (line) => setLog((lines) => [line, ...lines].slice(0, 6))

export const id = "events"
export const title = "Pointer events"
export const summary =
  "Hover lights a box, a click selects it, a click on empty space clears the selection. Handlers run on the CPU raycast; a drag to orbit does not count as a click."

function Box(props) {
  const name = nameOf(props.cell)
  const color = () => {
    if (selected() === name) return "#f2994a"
    if (hovered() === name) return "#8fb3ff"
    return "#3b4252"
  }
  return (
    <mesh
      name={name}
      position={[props.cell.column * 1.4, props.cell.row * 1.4, 0]}
      scale={selected() === name ? 1.15 : 1}
      onPointerOver={(event) => {
        event.stopPropagation()
        setHovered(name)
        document.body.style.cursor = "pointer"
      }}
      onPointerOut={() => {
        if (hovered() === name) setHovered(undefined)
        document.body.style.cursor = ""
      }}
    >
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color={color()} roughness={0.5} />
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
      <group
        rotation={[0.25, -0.35, 0]}
        onClick={(event) => {
          setSelected(event.object.name)
          record(`click ${event.object.name} (handler on the group)`)
        }}
        onPointerMissed={() => {
          if (selected()) record(`missed: cleared ${selected()}`)
          setSelected(undefined)
        }}
      >
        <For each={cells}>{(cell) => <Box cell={cell} />}</For>
      </group>
    </>
  )
}

export function Panel() {
  return (
    <div class="controls">
      <p>
        Selected: <b data-testid="selected">{selected() ?? "nothing"}</b>
      </p>
      <p>
        Hovered: <b>{hovered() ?? "nothing"}</b>
      </p>
      <ol class="event-log" aria-label="Last events">
        <For each={log()}>{(line) => <li>{line}</li>}</For>
      </ol>
    </div>
  )
}
