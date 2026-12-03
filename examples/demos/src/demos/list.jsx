// Demo 2: a keyed list and disposal. Every box builds its own geometry and
// material. Removing a box disposes them one microtask later, so the geometry
// counter under the canvas goes back down. Shuffling moves boxes in the same
// tick, which Tiga does not mistake for a removal: nothing is disposed or rebuilt.
import { createSignal, For } from "solid-js"

const palette = ["#56ccf2", "#6fcf97", "#f2c94c", "#eb5757", "#bb6bd9", "#f2994a"]
let nextId = 0
const makeBox = () => {
  const n = nextId++
  return { id: n, color: palette[n % palette.length], height: 0.6 + ((n * 37) % 10) / 8 }
}

const [boxes, setBoxes] = createSignal([makeBox(), makeBox(), makeBox()])

export const id = "list"
export const title = "Keyed list and disposal"
export const summary =
  "Add, remove and shuffle boxes. Each one owns a geometry and a material. Watch the geometry counter: removal disposes, a shuffle disposes nothing."

export function Scene() {
  return (
    <group position={[0, -1, 0]}>
      <For each={boxes()}>
        {(box, index) => (
          <mesh position={[(index() - (boxes().length - 1) / 2) * 1.1, box.height / 2, 0]}>
            <boxGeometry args={[0.9, box.height, 0.9]} />
            <meshStandardMaterial color={box.color} />
          </mesh>
        )}
      </For>
    </group>
  )
}

const shuffle = (list) => {
  const next = [...list]
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[next[i], next[j]] = [next[j], next[i]]
  }
  return next
}

export function Panel() {
  return (
    <div class="controls">
      <div class="buttons">
        <button
          type="button"
          onClick={() => setBoxes((list) => (list.length < 8 ? [...list, makeBox()] : list))}
        >
          Add
        </button>
        <button type="button" onClick={() => setBoxes((list) => list.slice(0, -1))}>
          Remove last
        </button>
        <button type="button" onClick={() => setBoxes((list) => shuffle(list))}>
          Shuffle
        </button>
        <button type="button" onClick={() => setBoxes([])}>
          Clear
        </button>
      </div>
      <p>
        {boxes().length} boxes. The geometry counter counts what the GPU holds after the last frame.
      </p>
    </div>
  )
}
