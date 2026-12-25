// Demo: the scene as data, from createInspector().
// - The scene sits in <Plugins use={[inspector.plugin]}>. The plugin learns,
//   for each element, its tag, the component that wrote it and its source
//   line (tiga({ editor: true }) adds those in dev).
// - The tree on the right is inspector.tree(): three's scene graph with each
//   mesh's geometry and material under it. The lights come from the demo
//   app's <Canvas>, outside the plugin, so they show three's class alone, as
//   does the mesh inside the <primitive>, which no element built.
// - Click a row for inspector.inspect(id): the props as written, and the
//   values three holds now. The spinner turns in useFrame without a prop, so
//   its rotation changes only in the values, read again four times a second.
// - "Add a box" and the colour button change the scene: subscribe() hears it
//   and the tree is read again. Nothing here asks for a frame.
import { createSignal, For, onCleanup, onSettled, Show } from "solid-js"
import { createInspector, Plugins, useFrame } from "solid-tiga"
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from "three"

const inspector = createInspector()

const [extra, setExtra] = createSignal(false)
const [warm, setWarm] = createSignal(false)
const [rows, setRows] = createSignal([])
// ownedWrite: also reset in onCleanup, when the demo closes.
const [selected, setSelected] = createSignal(undefined, { ownedWrite: true })
const [detail, setDetail] = createSignal()

export const id = "inspector"
export const title = "Inspector"
export const summary =
  "createInspector() lists every object with the element, component and line that made it. Click one for its props and live values."

// Built outside Tiga, as a loaded model would be: the inspector lists its
// insides without an element.
const model = new Group()
model.name = "model"
const inside = new Mesh(
  new BoxGeometry(0.6, 0.6, 0.6),
  new MeshStandardMaterial({ color: "#c58fff" }),
)
inside.name = "inside"
model.add(inside)
model.position.set(2.2, 0, 0)

function Spinner() {
  let mesh
  useFrame((_, delta) => {
    mesh.rotation.y += delta
  })
  return (
    <mesh ref={(node) => (mesh = node.object)} name="spinner" position={[-2.2, 0, 0]}>
      <torusKnotGeometry args={[0.45, 0.15, 96, 12]} />
      <meshStandardMaterial color="#5fd38d" />
    </mesh>
  )
}

function Crate(props) {
  return (
    <mesh name={props.name} position={props.position}>
      <boxGeometry />
      <meshStandardMaterial color={warm() ? "#f2994a" : "#8fb3ff"} />
    </mesh>
  )
}

export function Scene() {
  return (
    <Plugins use={[inspector.plugin]}>
      <group name="world">
        <Spinner />
        <Crate name="crate" position={[0, 0, 0]} />
        <Show when={extra()}>
          <Crate name="extra" position={[0, 1.4, 0]} />
        </Show>
        <primitive object={model} dispose={null} />
      </group>
    </Plugins>
  )
}

/** The tree as rows with a depth, for a flat list. */
function flatten(node, depth = 0, out = [], above = "") {
  // A shared material shows under each mesh: the key is the path, not the id.
  const key = `${above}>${node.id}${node.attach ?? ""}`
  out.push({ node, depth, key })
  for (const child of node.children) flatten(child, depth + 1, out, key)
  return out
}

/**
 * tree() builds new objects on every read, and <For> rebuilds a row whose
 * object is new. Hand back last read's row when nothing in it changed, so
 * only the rows that changed are rebuilt.
 */
const shownRows = new Map()
function keepRows(next) {
  const seen = new Set()
  const kept = next.map((row) => {
    const { children: _children, ...node } = row.node
    const shape = JSON.stringify(node)
    const key = row.key
    seen.add(key)
    const last = shownRows.get(key)
    if (last?.shape === shape) return last.row
    shownRows.set(key, { shape, row })
    return row
  })
  for (const key of shownRows.keys()) if (!seen.has(key)) shownRows.delete(key)
  return kept
}

/** `src/demos/inspector.jsx:47:5` to `inspector.jsx:47`. */
const shortSource = (source) => {
  const parts = source.split(":")
  const file = parts.slice(0, -2).join(":")
  return `${file.split("/").at(-1)}:${parts.at(-2)}`
}

function label(node) {
  const name = node.name ? ` "${node.name}"` : ""
  if (node.element) return `<${node.element.tag}>${name}`
  return `${node.type}${name}`
}

export function Panel() {
  onSettled(() => {
    const readTree = () => {
      const tree = inspector.tree()
      setRows(tree ? keepRows(flatten(tree)) : [])
    }
    readTree()
    const stop = inspector.subscribe(readTree)
    // Values move without a prop (the spinner), so the selection is read on a clock.
    const timer = setInterval(() => {
      const chosen = selected()
      setDetail(chosen === undefined ? undefined : inspector.inspect(chosen))
    }, 250)
    return () => {
      stop()
      clearInterval(timer)
    }
  })
  onCleanup(() => setSelected(undefined))

  return (
    <div class="controls">
      <div class="buttons">
        <button type="button" aria-pressed={extra()} onClick={() => setExtra(!extra())}>
          add a box
        </button>
        <button type="button" aria-pressed={warm()} onClick={() => setWarm(!warm())}>
          warm colours
        </button>
      </div>
      <ul class="scene-tree" data-testid="tree">
        <For each={rows()}>
          {(row) => (
            <li>
              <button
                type="button"
                aria-pressed={selected() === row.node.id}
                style={{ "padding-left": `${8 + row.depth * 14}px` }}
                class={{ part: row.node.kind !== "object", bare: !row.node.element }}
                onClick={() => {
                  setSelected(row.node.id)
                  setDetail(inspector.inspect(row.node.id))
                }}
              >
                <span>
                  {row.node.attach ? `${row.node.attach}: ` : ""}
                  {label(row.node)}
                </span>
                <small>
                  {row.node.element?.component ?? ""}
                  {row.node.element?.source ? ` ${shortSource(row.node.element.source)}` : ""}
                </small>
              </button>
            </li>
          )}
        </For>
      </ul>
      <Show when={detail()}>
        {(shown) => (
          <dl class="readout" data-testid="detail">
            {/* Keys are strings, the same each read: only the values update. */}
            <For each={Object.keys(shown().props)}>
              {(key) => (
                <>
                  <dt>{key}</dt>
                  <dd>{JSON.stringify(shown().props[key])}</dd>
                </>
              )}
            </For>
            <dt>three holds now</dt>
            <dd />
            <For each={Object.keys(shown().values)}>
              {(key) => (
                <>
                  <dt>{key}</dt>
                  <dd>{JSON.stringify(shown().values[key], round)}</dd>
                </>
              )}
            </For>
          </dl>
        )}
      </Show>
    </div>
  )
}

/** JSON.stringify replacer: three decimals for numbers. */
function round(_key, value) {
  return typeof value === "number" ? Math.round(value * 1000) / 1000 : value
}
