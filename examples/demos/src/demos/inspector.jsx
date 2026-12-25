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
//   and the tree is read again. Reading asks for no frame.
// - The painted ball mixes a texture with noise. Its useUniform()s are in the
//   tree under the material that uses them. Select one, or the material, and
//   the control calls inspector.preview(): the page changes, the code does not.
//   The signal still owns the value, so "mix signal" replaces what you set.
//   "Shaders built" stays still however far you drag.
import { createSignal, For, onCleanup, onSettled, Show } from "solid-js"
import { createInspector, Plugins, T, useFrame, useThree } from "solid-tiga"
import { useUniform } from "solid-tiga/tsl"
import { BoxGeometry, DataTexture, Group, Mesh, MeshStandardMaterial, SRGBColorSpace } from "three"
import { Fn, materialColor, mix, mx_noise_float, positionLocal, vec3 } from "three/tsl"
import { MeshStandardNodeMaterial } from "three/webgpu"

const inspector = createInspector()

const [extra, setExtra] = createSignal(false)
const [warm, setWarm] = createSignal(false)
const [spinning, setSpinning] = createSignal(true)
const [blend, setBlend] = createSignal(0.3)
// ownedWrite: also reset in onCleanup, when the demo closes.
const [shaders, setShaders] = createSignal(0, { ownedWrite: true })
const [rows, setRows] = createSignal([])
// ownedWrite: also reset in onCleanup, when the demo closes.
const [selected, setSelected] = createSignal(undefined, { ownedWrite: true })
// inspect() gives new objects on every read. Compare what is in them, so a read
// that found nothing new updates nothing.
const [detail, setDetail] = createSignal(undefined, {
  equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
})

export const id = "inspector"
export const title = "Inspector"
export const summary =
  "createInspector() lists every object with the element, component and line that made it, and each uniform under the material that uses it. Click one for its props and live values, and edit it on the page."

export const canvas = () => ({ frameloop: "demand" })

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

/** 64 by 64 texels, orange where `on(x, y)`. */
function pattern(on) {
  const size = 64
  const data = new Uint8Array(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    data.set(on(i % size, Math.floor(i / size)) ? [242, 153, 74, 255] : [39, 33, 64, 255], i * 4)
  }
  const texture = new DataTexture(data, size, size)
  texture.colorSpace = SRGBColorSpace
  texture.needsUpdate = true
  return texture
}
const checks = pattern((x, y) => ((x >> 2) + (y >> 3)) % 2 === 0)
const stripes = pattern((x) => (x >> 2) % 2 === 0)

function Painted(props) {
  const amount = useUniform(() => props.mix, { name: "mix" })
  const scale = useUniform(() => props.noiseScale, { name: "noise scale" })
  // Inside Fn(), which three runs only when it compiles the material.
  const surface = Fn(() => {
    const noise = mx_noise_float(positionLocal.mul(scale)).mul(0.5).add(0.5)
    return mix(materialColor, vec3(noise), amount)
  })()
  // Made here, not by Tiga: free their GPU memory with the component.
  onCleanup(() => {
    checks.dispose()
    stripes.dispose()
  })
  return (
    <mesh name="painted" position={[0, -1.9, 0]}>
      <sphereGeometry args={[1.1, 64, 48]} />
      <T is={MeshStandardNodeMaterial} map={checks} colorNode={surface} roughness={0.6} />
    </mesh>
  )
}

/** Counts the shaders three builds, through its debug hook. */
function CountShaders() {
  const three = useThree()
  let debug
  useFrame(
    () => {
      if (debug) return
      debug = three.renderer.debug
      debug.onNodeBuilderCreated = () => setShaders((count) => count + 1)
    },
    { phase: "input", autoInvalidate: false },
  )
  onCleanup(() => {
    if (debug) debug.onNodeBuilderCreated = null
    setShaders(0)
  })
  return null
}

function Spinner() {
  let mesh
  useFrame(
    ({ delta }) => {
      mesh.rotation.y += delta
    },
    { running: spinning },
  )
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
      <CountShaders />
      <group name="world">
        <Painted mix={blend()} noiseScale={4} />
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
  if (node.kind === "uniform") return `uniform${name} (${node.type})`
  if (node.element) return `<${node.element.tag}>${name}`
  return `${node.type}${name}`
}

/** How far each uniform's slider goes: TSL knows a type, not a range. */
const ranges = { mix: [0, 1], "noise scale": [0.5, 12] }

/** Controls for what is selected. Each one previews: nothing here writes a signal. */
function Edit(props) {
  const preview = (prop, value) => {
    inspector.preview(props.detail.id, prop, value)
    setDetail(inspector.inspect(props.detail.id))
  }
  return (
    <>
      <Show when={props.detail.kind === "uniform" && ranges[props.detail.name]}>
        {(range) => (
          <label>
            <span>{props.detail.name}</span>
            <input
              type="range"
              min={range()[0]}
              max={range()[1]}
              step={0.01}
              value={props.detail.values.value}
              onInput={(event) => preview("value", Number(event.currentTarget.value))}
            />
            <output>{props.detail.values.value.toFixed(2)}</output>
          </label>
        )}
      </Show>
      <Show when={props.detail.kind === "material"}>
        <label>
          <span>color</span>
          <input
            type="color"
            value={props.detail.values.color}
            onInput={(event) => preview("color", event.currentTarget.value)}
          />
        </label>
      </Show>
      <Show when={Boolean(props.detail.props.map)}>
        <button
          type="button"
          onClick={() =>
            preview("map", inspector.objectOf(props.detail.id).map === checks ? stripes : checks)
          }
        >
          swap texture
        </button>
      </Show>
    </>
  )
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
        <button type="button" aria-pressed={spinning()} onClick={() => setSpinning(!spinning())}>
          spin
        </button>
        <button type="button" onClick={() => setBlend(blend() > 0.8 ? 0.3 : blend() + 0.3)}>
          mix signal: {blend().toFixed(1)}
        </button>
      </div>
      <p>
        shaders built: <output data-testid="shaders">{shaders()}</output>
      </p>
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
                  {(row.node.element ?? row.node.uniform)?.component ?? ""}
                  {row.node.element?.source ? ` ${shortSource(row.node.element.source)}` : ""}
                  {row.node.uniform?.follows ? ` ${row.node.uniform.follows}` : ""}
                </small>
              </button>
            </li>
          )}
        </For>
      </ul>
      <Show when={detail()}>{(shown) => <Edit detail={shown()} />}</Show>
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
