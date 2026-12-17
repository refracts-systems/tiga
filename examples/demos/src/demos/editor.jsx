// Demo 13: edit the scene in the browser, and the source file follows.
// - tiga({ editor: true }) in vite.config.js tags each element with where it
//   is written. <Editor> lets you click one and drag it with three's
//   TransformControls. When the drag ends, the new position, rotation or
//   scale goes over Vite's HMR channel and into this file.
// - Only literal values are written: the blue box's position is a literal,
//   the row of spheres comes from <For>, so the editor refuses to move all
//   three from one drag.
// - Dev server only (pnpm dev). The built demos have no source tags, so
//   nothing can be selected there.
import { createSignal, For, onCleanup } from "solid-js"
import { Editor } from "@solid-tiga/web/editor"

export const id = "editor"
export const title = "Editor"
export const summary =
  "pnpm dev only. Click an object, drag the gizmo, and this demo's source file changes. W, E and R switch move, rotate and scale; Escape deselects."

const [log, setLog] = createSignal([])
const record = (line) => setLog((lines) => [line, ...lines].slice(0, 6))

export function Scene() {
  return (
    <Editor hot={import.meta.hot} onError={(message) => record(`not written: ${message}`)}>
      <mesh position={[-1.6, -13.0926, -101.9223]} castShadow>
        <boxGeometry />
        <meshStandardMaterial color="#8fb3ff" />
      </mesh>
      <mesh position={[-0.839, -0.2127, -17.1592]} rotation={[-0.3505, -0.5004, -1.1596]}>
        <torusKnotGeometry args={[0.45, 0.15, 96, 16]} />
        <meshStandardMaterial color="#f2994a" />
      </mesh>
      <For each={[-1, 0, 1]}>
        {(x) => (
          <mesh position={[x, -0.6, 1.5]} scale={0.3}>
            <sphereGeometry />
            <meshStandardMaterial color="#5fd38d" />
          </mesh>
        )}
      </For>
    </Editor>
  )
}

const written = (result) => {
  if (result.ok) record(`written: ${result.source.split(":").slice(0, 2).join(":")}`)
}

export function Panel() {
  import.meta.hot?.on("tiga:written", written)
  onCleanup(() => import.meta.hot?.off("tiga:written", written))
  return (
    <>
      <p>
        {import.meta.hot
          ? "Writes go to src/demos/editor.jsx."
          : "This is a build: there is no dev server to write to."}
      </p>
      <ol class="event-log" aria-label="Last writes">
        <For each={log()}>{(line) => <li>{line}</li>}</For>
      </ol>
    </>
  )
}
