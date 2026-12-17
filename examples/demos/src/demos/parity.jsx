// Demo 10: R3F's <Canvas> options and useThree() state, in Tiga.
// - The shared <Canvas> has `shadows` on; the light, the box and the floor opt
//   in with castShadow and receiveShadow, as in R3F.
// - `flat` turns off ACES tone mapping (on by default, as in R3F); `dpr`
//   switches the pixel ratio. This demo passes both to the shared <Canvas>.
// - `const { size, viewport } = useThree()` keeps working after destructuring:
//   they are accessors, so the bar under the box stays 80% of the view's width
//   when the window resizes.
// - The readout copies size, viewport, dpr and pointer in useFrame: the panel
//   is DOM outside the canvas, and a frame callback may write signals.
// - The shadows buttons pass a deferred async value to <Canvas shadows>: each
//   choice arrives 800 ms later, as if fetched. The old shadows stay until
//   then. "percentage" and "variance" look alike at radius 1; raise the radius
//   slider to see VSM's smooth blur against PCF's dithered edge.
// - The radius slider moves at once (a plain signal). Letting go of it saves
//   the value: the light gets it from createDeferred 400 ms later, as if a
//   server confirmed it. One save per drag, not one per step, which Solid's
//   diagnostics flag (ABANDONED_FLIGHTS, WASTED_RECOMPUTE). The rest of the
//   screen keeps updating while it waits: a createMemo refetch would hold the
//   readout too.
// - "Fetch readings" does the same for element props: the bars' heights and
//   colours, and how many bars there are, come from an async memo.
import { createDeferred, createSignal, For, isPending } from "solid-js"
import { useFrame, useThree } from "solid-tiga"

const dprChoices = [
  { label: "1", value: 1 },
  { label: "[1, 2]", value: [1, 2] },
  { label: "2", value: 2 },
]

const shadowChoices = [
  { label: "off", value: false },
  { label: "percentage", value: "percentage" },
  { label: "variance", value: "variance" },
]

const [flat, setFlat] = createSignal(false)
const [shadowChoice, setShadowChoice] = createSignal(shadowChoices[1])
let fetched = false
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
// Stands in for a fetch: the first value is ready, later ones take 800 ms.
const shadows = createDeferred(() => {
  const { value } = shadowChoice()
  return fetched ? wait(800).then(() => value) : value
})
const [dprChoice, setDprChoice] = createSignal(dprChoices[1])
const sameInfo = (a, b) => a && b && Object.keys(a).every((key) => a[key] === b[key])
const [info, setInfo] = createSignal(undefined, { equals: sameInfo })

export const id = "parity"
export const title = "Canvas & useThree"
export const summary =
  "R3F's <Canvas> options (shadows, flat, dpr) and useThree() state (size, viewport, pointer, clock) work in Tiga. Resize the window and move the pointer over the canvas."

// Stands in for a sensor API: 2 to 5 readings, each a height and a colour.
const [reading, setReading] = createSignal(0)
const palette = ["#5fd38d", "#56ccf2", "#f2c94c", "#eb5757"]
function readings(seed) {
  const count = 2 + (seed % 4)
  return Array.from({ length: count }, (_, i) => {
    const value = ((seed * 7 + i * 13) % 10) / 10
    return { id: i, height: 0.3 + value * 1.6, color: palette[Math.floor(value * palette.length)] }
  })
}
const sensors = createDeferred(() => {
  const seed = reading()
  return seed === 0 ? readings(seed) : wait(800).then(() => readings(seed))
})

// The slider's own value moves at once. The saved one changes when the slider
// is let go, and the light gets it 400 ms later.
const [radius, setRadius] = createSignal(1)
const [savedRadius, setSavedRadius] = createSignal(1)
let saving = false
const appliedRadius = createDeferred(() => {
  const value = savedRadius()
  return saving ? wait(400).then(() => value) : value
})

/** Props for the shared <Canvas>. */
export const canvas = () => ({
  flat: flat(),
  dpr: dprChoice().value,
  // A getter, so only the Canvas's shadows effect waits for the memo.
  get shadows() {
    return shadows()
  },
  get shadowRadius() {
    return appliedRadius()
  },
})

function Readout() {
  const three = useThree()
  useFrame(() => {
    const { width, height } = three.size()
    const viewport = three.viewport()
    setInfo({
      size: `${width} × ${height}`,
      viewport: `${viewport.width.toFixed(2)} × ${viewport.height.toFixed(2)}`,
      dpr: String(viewport.dpr),
      pointer: `${three.pointer.x.toFixed(2)}, ${three.pointer.y.toFixed(2)}`,
      clock: three.clock.elapsedTime.toFixed(1),
    })
  })
  return null
}

export function Scene() {
  const { viewport, clock } = useThree()
  let box
  useFrame(() => {
    box.object.rotation.y = clock.elapsedTime * 0.6
  })
  return (
    <>
      <Readout />
      <mesh ref={(node) => (box = node)} position={[0, 0.2, 0]} castShadow>
        <boxGeometry args={[1.4, 1.4, 1.4]} />
        <meshStandardMaterial color="#f2994a" roughness={0.4} />
      </mesh>
      <mesh position={[0, -1.2, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[12, 8]} />
        <meshStandardMaterial color="#3b4252" roughness={0.9} />
      </mesh>
      <For each={sensors()}>
        {(sensor) => (
          <mesh
            position={[2.6 + sensor.id * 0.35, -1.2 + sensor.height / 2, -0.5]}
            scale={[0.25, sensor.height, 0.25]}
            castShadow
          >
            <boxGeometry />
            <meshStandardMaterial color={sensor.color} />
          </mesh>
        )}
      </For>
      {/* 80% of the view's width at the origin, whatever the window size. */}
      <mesh position={[0, -2.2, 0]} scale={[viewport().width * 0.8, 0.08, 0.08]}>
        <boxGeometry />
        <meshBasicMaterial color="#5fd38d" />
      </mesh>
    </>
  )
}

export function Panel() {
  return (
    <div class="controls">
      <label>
        <span>flat (no tone mapping)</span>
        <input
          type="checkbox"
          checked={flat()}
          onChange={(event) => setFlat(event.currentTarget.checked)}
        />
      </label>
      <div class="buttons" role="radiogroup" aria-label="Pixel ratio">
        <For each={dprChoices}>
          {(choice) => (
            <button
              type="button"
              role="radio"
              aria-checked={dprChoice() === choice}
              onClick={() => setDprChoice(choice)}
            >
              dpr {choice.label}
            </button>
          )}
        </For>
      </div>
      <div class="buttons" role="radiogroup" aria-label="Shadows">
        <For each={shadowChoices}>
          {(choice) => (
            <button
              type="button"
              role="radio"
              aria-checked={shadowChoice() === choice}
              onClick={() => {
                fetched = true
                setShadowChoice(choice)
              }}
            >
              shadows {choice.label}
            </button>
          )}
        </For>
      </div>
      <label>
        <span>
          shadow radius {radius().toFixed(1)} → light {appliedRadius().toFixed(1)}
          {isPending(appliedRadius) ? " (saving…)" : ""}
        </span>
        <input
          type="range"
          min="0"
          max="12"
          step="0.5"
          value={radius()}
          onInput={(event) => setRadius(Number(event.currentTarget.value))}
          onChange={(event) => {
            saving = true
            setSavedRadius(Number(event.currentTarget.value))
          }}
        />
      </label>
      <p data-testid="shadows-status">
        {isPending(shadows) ? "loading shadows…" : "shadows ready"}
      </p>
      <button type="button" onClick={() => setReading((n) => n + 1)}>
        Fetch readings
      </button>
      <p data-testid="sensors-status">
        {isPending(sensors) ? "loading readings…" : `${sensors().length} readings`}
      </p>
      <dl class="readout">
        <For each={["size", "viewport", "dpr", "pointer", "clock"]}>
          {(key) => (
            <>
              <dt>{key}</dt>
              <dd data-testid={key}>{info()?.[key] ?? "–"}</dd>
            </>
          )}
        </For>
      </dl>
    </div>
  )
}
