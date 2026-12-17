// Demo 13: edit the scene in the browser, and the source file follows.
// - tiga({ editor: true }) in vite.config.js tags each element with where it
//   is written. <Editor> lets you click one and drag it with three's
//   TransformControls. When the drag ends, the new position, rotation or
//   scale goes over Vite's HMR channel and into this file.
// - Only literal values are written: the blue box's position is a literal,
//   the row of spheres comes from <For>, so the editor refuses to move all
//   three from one drag.
// - The panel edits the selected mesh's other literal props and those of its
//   material: color, roughness, wireframe. Each one goes to this file when the
//   field is committed; a number previews while it changes.
// - Dev server only (pnpm dev). The built demos have no source tags, so
//   nothing can be selected there.
import { createSignal, For, onCleanup, Show } from "solid-js"
import { Color } from "three"
import { Editor } from "@solid-tiga/web/editor"

export const id = "editor"
export const title = "Editor"
export const summary =
  "pnpm dev only. Click an object, drag the gizmo or change a field in the panel, and this demo's source file changes. W, E and R switch move, rotate and scale; Ctrl+Z undoes; Escape deselects."

const [log, setLog] = createSignal([])
const record = (line) => setLog((lines) => [line, ...lines].slice(0, 6))

// The selection, as the panel shows it: one block per element, each with the
// props the file holds as literals. Transforms are left to the gizmo.
const [blocks, setBlocks] = createSignal([])
const [values, setValues] = createSignal({})
const keyOf = (node, prop) => `${node.source}|${prop}`
const gizmo = new Set(["position", "rotation", "scale"])
let selection = 0

async function select(targets) {
  const mine = ++selection
  const read = await Promise.all(targets.map((target) => target.read()))
  if (mine !== selection) return
  const next = {}
  setBlocks(
    targets
      .map((target, index) => {
        const result = read[index]
        if ("error" in result) return { target, props: [], other: [], error: result.error }
        const props = Object.keys(result.literals).filter((prop) => !gizmo.has(prop))
        for (const prop of props) next[keyOf(target.node, prop)] = result.literals[prop]
        // Inside <For>: one field would write every copy, so it is shown, not edited.
        return { target, props, other: result.other, locked: target.locked }
      })
      // A bare <boxGeometry /> has nothing to show.
      .filter((block) => block.error || block.props.length > 0 || block.other.length > 0),
  )
  setValues(next)
}

const showChange = (node, prop, value) =>
  setValues((all) => ({ ...all, [keyOf(node, prop)]: value }))

export function Scene() {
  return (
    <Editor
      hot={import.meta.hot}
      onSelect={select}
      onChange={showChange}
      onError={(message) => record(`not written: ${message}`)}
    >
      <mesh position={[-1.6, 0.5, 0]} castShadow>
        <boxGeometry />
        <meshStandardMaterial color="#8fb3ff" roughness={0.4} metalness={0.1} wireframe={false} />
      </mesh>
      <mesh position={[1.4, 0.6, 0.4]} rotation={[0, 0.6, 0]}>
        <torusKnotGeometry args={[0.45, 0.15, 96, 16]} />
        <meshStandardMaterial color="#f2994a" roughness={0.6} />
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

/** One field for one literal prop: a color, a number, a checkbox or text. */
function Field(props) {
  const value = () => values()[keyOf(props.target.node, props.prop)]
  const commit = (next) => props.target.commit(props.prop, next)
  const kind = () => {
    const current = value()
    if (typeof current === "boolean") return "boolean"
    if (typeof current === "number") return "number"
    if (props.prop === "color" || props.prop.endsWith("-color")) return "color"
    return typeof current === "string" ? "text" : "other"
  }
  return (
    <label class="editor-field">
      <span>{props.prop}</span>
      <Show when={kind() === "number"}>
        <input
          type="number"
          disabled={props.disabled}
          step="0.05"
          value={value()}
          onInput={(event) => {
            const next = event.currentTarget.valueAsNumber
            if (Number.isFinite(next)) props.target.preview(props.prop, next)
          }}
          onChange={(event) => {
            const next = event.currentTarget.valueAsNumber
            if (Number.isFinite(next)) commit(next)
          }}
        />
      </Show>
      <Show when={kind() === "boolean"}>
        <input
          type="checkbox"
          disabled={props.disabled}
          checked={value()}
          onChange={(event) => commit(event.currentTarget.checked)}
        />
      </Show>
      <Show when={kind() === "color"}>
        <input
          type="color"
          disabled={props.disabled}
          value={`#${new Color(value()).getHexString()}`}
          onInput={(event) => props.target.preview(props.prop, event.currentTarget.value)}
          onChange={(event) => commit(event.currentTarget.value)}
        />
      </Show>
      <Show when={kind() === "text"}>
        <input
          type="text"
          disabled={props.disabled}
          value={value()}
          onChange={(event) => commit(event.currentTarget.value)}
        />
      </Show>
      <Show when={kind() === "other"}>
        <code>{JSON.stringify(value())}</code>
      </Show>
    </label>
  )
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
      <Show when={blocks().length > 0} fallback={<p>Click an object to edit its props.</p>}>
        <For each={blocks()}>
          {(block) => (
            <fieldset class="editor-block">
              <legend>
                &lt;{block.target.node.tag}&gt;
                <Show when={block.target.node.component}> in {block.target.node.component}</Show>
              </legend>
              <Show when={block.error}>
                <p>{block.error}</p>
              </Show>
              <Show when={block.locked}>
                <p class="editor-other">
                  Read only: this element draws more than one object (a list or a reused component).
                </p>
              </Show>
              <For each={block.props}>
                {(prop) => (
                  <Field target={block.target} prop={prop} disabled={Boolean(block.locked)} />
                )}
              </For>
              <Show when={block.other.length > 0}>
                <p class="editor-other">Set elsewhere: {block.other.join(", ")}</p>
              </Show>
            </fieldset>
          )}
        </For>
      </Show>
      <ol class="event-log" aria-label="Last writes">
        <For each={log()}>{(line) => <li>{line}</li>}</For>
      </ol>
    </>
  )
}
