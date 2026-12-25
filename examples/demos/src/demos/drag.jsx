// Demo 11: R3F's other events, written the Solid 2 way.
// - Drag a box: onPointerDown calls event.target.setPointerCapture(), so the
//   box keeps getting moves when the pointer leaves it, and the canvas keeps
//   getting them when the pointer leaves the canvas. The box follows the ray
//   on the z = 0 plane. Capture ends on pointer up, with onLostPointerCapture.
//   The log then says how many moves the browser sent and how many times the
//   handler ran: once per frame, with every move in event.coalesced.
// - Click a box (no drag): its color goes to the next one at once. That is a
//   guess from createOptimistic, written inside an action that "saves" it to a
//   fake server for 800 ms. Every third save fails, and the guess reverts.
// - Double click: the box goes back home. Right click: onContextMenu calls
//   nativeEvent.preventDefault(), so no browser menu, and locks the box.
// - Wheel over a box: event.deltaY scales it. The wheel listener is passive,
//   as in R3F, so the page still scrolls.
// - As in R3F, an event reaches every object under the pointer, so each
//   handler calls stopPropagation(): a click on two overlapping boxes changes
//   only the front one. The box last grabbed comes to the front, 0.01
//   nearer the camera, so overlapping faces never share a plane.
import { action, createOptimistic, createSignal, For, onCleanup } from "solid-js"
import { Plane, Vector3 } from "three"

const palette = ["#8fb3ff", "#5fd38d", "#f2994a", "#eb5757"]
const homes = [-2, 0, 2]

// ownedWrite: also reset in onCleanup, when the demo closes.
const [log, setLog] = createSignal([], { ownedWrite: true })
const record = (line) => setLog((lines) => [line, ...lines].slice(0, 8))
const [saving, setSaving] = createSignal(0)
// Back to front: the last box grabbed is drawn nearest.
const [order, setOrder] = createSignal([0, 1, 2])
const toFront = (index) => setOrder((list) => [...list.filter((other) => other !== index), index])
let saves = 0

const floor = new Plane(new Vector3(0, 0, 1), 0)
const hit = new Vector3()
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export const id = "drag"
export const title = "Drag, wheel & actions"
export const summary =
  "Drag a box (pointer capture), click to save its color through an action with an optimistic guess, double click to send it home, right click to lock it, wheel to scale it."

function Box(props) {
  const [position, setPosition] = createSignal([homes[props.index], 0])
  // 0.01 apart: enough for the depth buffer at this distance, too little to see.
  const depth = () => order().indexOf(props.index) * 0.01
  const [scale, setScale] = createSignal(1)
  const [locked, setLocked] = createSignal(false)
  // The server's color, and a guess over it while a save runs.
  const [saved, setSaved] = createSignal(props.index)
  const [shown, setShown] = createOptimistic(() => saved())
  let grab

  // Writes inside an action wait for it to finish, so the in-flight count is
  // kept outside it.
  const save = action(function* (next) {
    setShown(next)
    yield wait(800)
    saves++
    if (saves % 3 === 0) throw new Error("server said no")
    setSaved(next)
    record(`box ${props.index + 1}: saved ${palette[next]}`)
  })

  return (
    <mesh
      position={[...position(), depth()]}
      scale={scale()}
      onPointerDown={(event) => {
        if (event.button !== 0 || locked()) return
        event.stopPropagation()
        toFront(props.index)
        event.target.setPointerCapture(event.pointerId)
        const [x, y] = position()
        grab = { dx: event.point.x - x, dy: event.point.y - y, moves: 0, calls: 0 }
      }}
      onPointerMove={(event) => {
        if (!grab || !event.ray.intersectPlane(floor, hit)) return
        grab.moves += event.coalesced.length
        grab.calls++
        setPosition([hit.x - grab.dx, hit.y - grab.dy])
      }}
      onLostPointerCapture={() => {
        if (grab?.calls) {
          record(`box ${props.index + 1}: ${grab.moves} moves, ${grab.calls} handler calls`)
        }
        grab = undefined
      }}
      onClick={(event) => {
        event.stopPropagation()
        if (event.delta > 2 || locked()) return
        setSaving((count) => count + 1)
        save((shown() + 1) % palette.length)
          .catch((error) => record(`box ${props.index + 1}: ${error.message}, color reverted`))
          .finally(() => setSaving((count) => count - 1))
      }}
      onDoubleClick={(event) => {
        event.stopPropagation()
        setPosition([homes[props.index], 0])
        setScale(1)
        record(`box ${props.index + 1}: home`)
      }}
      onContextMenu={(event) => {
        event.stopPropagation()
        event.nativeEvent.preventDefault()
        const next = !locked()
        setLocked(next)
        record(`box ${props.index + 1}: ${next ? "locked" : "unlocked"}`)
      }}
      onWheel={(event) => {
        event.stopPropagation()
        setScale((value) => Math.min(2.5, Math.max(0.4, value * (1 - event.deltaY * 0.001))))
      }}
    >
      <boxGeometry args={[1.2, 1.2, 1.2]} />
      <meshStandardMaterial
        color={palette[shown()]}
        roughness={locked() ? 0.9 : 0.4}
        wireframe={locked()}
      />
    </mesh>
  )
}

export function Scene() {
  onCleanup(() => setLog([]))
  return <For each={[0, 1, 2]}>{(index) => <Box index={index} />}</For>
}

export function Panel() {
  return (
    <div class="controls">
      <p>
        Saves in flight: <b data-testid="saving">{saving()}</b>
      </p>
      <ol class="event-log" aria-label="Last events">
        <For each={log()}>{(line) => <li>{line}</li>}</For>
      </ol>
    </div>
  )
}
