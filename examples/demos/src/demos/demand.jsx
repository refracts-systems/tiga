// Demo 9: frameloop="demand". The canvas draws only when something changed.
// - Hover and click write signals that feed props (color, scale). Applying a
//   changed prop asks the loop for one frame, with no invalidate().
// - "Spin" is a useFrame with running={spin}. While it runs it asks for the
//   next frame; unticked, it pauses and the loop rests. Ticking it again wakes
//   the loop, with no invalidate().
// - The orbit controls move the camera directly, not through a prop, so they
//   call invalidate() on "change" (see Orbit in ./extend.jsx).
// - The frame counter is DOM only, and its useFrame passes
//   autoInvalidate: false: it counts frames without asking for any.
// - "Why" lists what asked for the last frame, from loop.trace().
// - "Plant a loop" mounts a useFrame that only counts and keeps the default
//   autoInvalidate, so the loop never rests. watchWastedFrames() notices
//   after two seconds of identical frames and names it. Spin keeps the loop
//   awake too, but each frame draws something new, so it is not reported.
// - "Plant a leak" mounts a box whose geometry is built in the component and
//   passed as a prop, so Tiga never disposes it. Untick it and watchLeaks()
//   names it a second later: the geometry left the scene without dispose().
import { createSignal, For, onCleanup, Show } from "solid-js"
import { BoxGeometry } from "three"
import { describeReason, useFrame, useThree, watchLeaks, watchWastedFrames } from "solid-tiga"
import { Orbit } from "./extend.jsx"

const [mode, setMode] = createSignal("demand")
const [frames, setFrames] = createSignal(0)
const [spin, setSpin] = createSignal(false)
const [angle, setAngle] = createSignal(0)
const [selected, setSelected] = createSignal()
// ownedWrite: also reset in onCleanup, when the demo closes.
const [hovered, setHovered] = createSignal(undefined, { ownedWrite: true })
const [why, setWhy] = createSignal([], { ownedWrite: true })
const [planted, setPlanted] = createSignal(false)
const [wasted, setWasted] = createSignal(undefined, { ownedWrite: true })
const [leaky, setLeaky] = createSignal(false)
const [leaks, setLeaks] = createSignal([], { ownedWrite: true })

export const id = "demand"
export const title = "Demand mode"
export const summary =
  'frameloop="demand" draws only when a prop changed, a node came or went, or the canvas resized. Leave the scene alone and the frame counter stops.'

/** Props for the shared <Canvas>: this demo switches its frame loop. */
export const canvas = () => ({ frameloop: mode() })

const colors = ["#8fb3ff", "#5fd38d", "#f2994a"]

function Counter() {
  useFrame(
    () => {
      setFrames((count) => count + 1)
    },
    { autoInvalidate: false },
  )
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

// Reads the loop's trace into DOM-only signals: nothing in the scene reads
// them, so showing the trace never asks for a frame itself.
function Trace() {
  const three = useThree()
  const { loop, scene } = three
  const stopTrace = loop.trace((record) => {
    const counts = new Map()
    for (const { reason } of record.requests) {
      const text = describeReason(reason)
      counts.set(text, (counts.get(text) ?? 0) + 1)
    }
    setWhy([...counts].map(([text, count]) => (count > 1 ? `${text} ×${count}` : text)))
  })
  const stopWatch = watchWastedFrames({
    loop,
    scene,
    camera: () => three.camera,
    onReport: setWasted,
  })
  // Checked on a timer, not per frame: a resting demand loop draws no frames.
  const leakWatch = watchLeaks({ scene })
  const timer = setInterval(() => {
    const report = leakWatch.check()
    if (report.leaks.length > 0) setLeaks((list) => [...list, ...report.leaks])
  }, 500)
  onCleanup(() => {
    clearInterval(timer)
    leakWatch.stop()
    setLeaks([])
    stopTrace()
    stopWatch()
    setWhy([])
    setWasted(undefined)
  })
  return null
}

// The planted loop: a useFrame that changes nothing on screen. useFrame
// defaults autoInvalidate to true, so in demand mode it asks for every frame.
function PlantedLoop() {
  // Counted and never shown: the frames change nothing.
  const counted = { ticks: 0 }
  useFrame(
    () => {
      counted.ticks++
    },
    { name: "planted counter" },
  )
  onCleanup(() => setWasted(undefined))
  return null
}

// The planted leak: Tiga disposes a <boxGeometry> child, but a geometry
// passed as a prop is the component's to dispose, and this one never does.
function LeakyBox() {
  return (
    <mesh position={[0, -1.6, 0]} scale={0.5} geometry={new BoxGeometry()}>
      <meshStandardMaterial color="#ff6b6b" />
    </mesh>
  )
}

function Spinner() {
  useFrame(({ delta }) => setAngle((value) => value + delta), { running: spin, name: "spin" })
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
      <Trace />
      <Show when={planted()}>
        <PlantedLoop />
      </Show>
      <Show when={leaky()}>
        <LeakyBox />
      </Show>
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
      <label>
        <span>plant a loop (useFrame that changes nothing)</span>
        <input
          type="checkbox"
          checked={planted()}
          onChange={(event) => setPlanted(event.currentTarget.checked)}
        />
      </label>
      <label>
        <span>plant a leak (geometry passed as a prop, never disposed)</span>
        <input
          type="checkbox"
          checked={leaky()}
          onChange={(event) => setLeaky(event.currentTarget.checked)}
        />
      </label>
      <p>In demand mode the counter moves only while you hover, click, drag or spin.</p>
      <p>
        Why the last frame ran:{" "}
        <b data-testid="why">{why().length > 0 ? why().join(", ") : "nothing asked"}</b>
      </p>
      <For each={leaks()}>
        {(leak) => (
          <p role="alert" data-testid="leak">
            Leaked {leak.type}: {leak.heldBy} left the scene without dispose().
          </p>
        )}
      </For>
      <Show when={wasted()}>
        {(report) => (
          <p role="alert" data-testid="wasted">
            {report().frames} frames in {report().seconds.toFixed(1)}s drew the same picture. Kept
            awake by{" "}
            {report()
              .keptAwakeBy.map((entry) => entry.callback)
              .join(", ")}
            .
          </p>
        )}
      </Show>
    </div>
  )
}
