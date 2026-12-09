// The Tiga Stress scenario's scene: the same work done through Tiga JSX and
// through plain three.js calls, side by side, so the report can compare them.
// Everything here is local to the page: nothing goes to the room.
//
//   reactive  N meshes whose positions follow a signal that changes every frame
//   churn     a keyed <For> that mounts and unmounts meshes every frame
//   async     per-chunk components that load with createMemo(async) under
//             <Loading> and <Errored>; a few of the loads fail on purpose
import {
  createEffect,
  createMemo,
  createSignal,
  Errored,
  flush,
  For,
  Loading,
  Show,
} from "solid-js"
import { useFrame, useThree } from "solid-tiga"
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from "three"

/** One geometry and material for the reactive meshes, owned by this module. */
const box = new BoxGeometry(0.35, 0.35, 0.35)
const paint = new MeshBasicMaterial({ color: "#f2c14e" })
const failed = new MeshBasicMaterial({ color: "#d64545" })
const proxy = new MeshBasicMaterial({ color: "#8a8f98" })

/** Where item `i` of `n` sits: a square grid in front of the camera. */
function slot(i, n, center) {
  const side = Math.ceil(Math.sqrt(n))
  return [
    center.x + 8 + (i % side) * 0.6,
    center.y,
    center.z - side * 0.3 + Math.floor(i / side) * 0.6,
  ]
}

/** Every fifth item of twenty fails to load, so the <Errored> path runs as often as a real flaky network would. */
export const fails = (id) => id % 20 === 7

/** A simulated chunk load: 5–50 ms, deterministic per id. */
export function loadChunk(id) {
  const ms = 5 + ((id * 7919) % 46)
  return new Promise((resolve, reject) =>
    setTimeout(() => (fails(id) ? reject(new Error(`chunk ${id} failed`)) : resolve(ms)), ms),
  )
}

/**
 * The controller the scenario drives. `mode` picks what the scene shows;
 * the arrays collect one timing per frame.
 */
export function createStress() {
  const [mode, setMode] = createSignal({ kind: "off" })
  const [time, setTime] = createSignal(0)
  const [items, setItems] = createSignal([])
  const stress = {
    mode,
    time,
    items,
    /** Milliseconds per frame spent applying the frame's change (signal write + flush, or the loop). */
    updates: [],
    /** Async chunks: mount → loaded mesh in the scene, milliseconds. */
    settled: [],
    errors: 0,
    mounted: 0,
    renderer: undefined,
    /** The imperative twin's group, for imperativeAsync. */
    group: undefined,
    center: { x: 0, y: 0, z: 0 },
    set(next) {
      this.updates = []
      this.settled = []
      this.errors = 0
      this.mounted = 0
      setItems(next.items ?? [])
      setMode(next)
      flush()
    },
    setTime,
    setItems,
    /** GPU-side objects three is holding, to spot leaks after a phase. */
    memory() {
      const m = this.renderer?.info.memory
      return m ? { geometries: m.geometries, textures: m.textures } : undefined
    },
  }
  return stress
}

function Reactive(props) {
  const s = props.stress
  const n = s.items().length
  return (
    <For each={s.items()}>
      {(id) => {
        const [x, y, z] = slot(id, n, s.center)
        return (
          <mesh
            geometry={box}
            material={paint}
            position={[x, y + Math.sin(s.time() * 3 + id * 0.1) * 0.6, z]}
          />
        )
      }}
    </For>
  )
}

function Churn(props) {
  const s = props.stress
  return (
    <For each={s.items()}>
      {(id) => {
        s.mounted++
        const [x, y, z] = slot(id % 2000, 2000, s.center)
        // Its own geometry and material: Tiga builds them, so Tiga must dispose them.
        return (
          <mesh position={[x, y, z]}>
            <boxGeometry args={[0.3, 0.3, 0.3]} />
            <meshBasicMaterial color="#5fb878" />
          </mesh>
        )
      }}
    </For>
  )
}

function AsyncChunk(props) {
  const s = props.stress
  const start = performance.now()
  const loaded = createMemo(async () => {
    await loadChunk(props.id)
    return box
  })
  createEffect(loaded, () => {
    s.settled.push(performance.now() - start)
  })
  const [x, y, z] = slot(props.id, s.items().length, s.center)
  return <mesh geometry={loaded()} material={paint} position={[x, y + 1, z]} />
}

function Async(props) {
  const s = props.stress
  return (
    <For each={s.items()}>
      {(id) => {
        const [x, y, z] = slot(id, s.items().length, s.center)
        return (
          <Errored
            fallback={() => {
              s.errors++
              return <mesh geometry={box} material={failed} position={[x, y + 1, z]} />
            }}
          >
            <Loading fallback={<mesh geometry={box} material={proxy} position={[x, y, z]} />}>
              <AsyncChunk id={id} stress={s} />
            </Loading>
          </Errored>
        )
      }}
    </For>
  )
}

/** The imperative twin: plain three.js objects under one group, the same work each frame. */
class Imperative {
  group = new Group()
  meshes = new Map()

  clear() {
    for (const mesh of this.meshes.values()) this.#drop(mesh)
    this.meshes.clear()
  }

  sync(kind, ids, center) {
    const keep = new Set(ids)
    for (const [id, mesh] of this.meshes) {
      if (keep.has(id)) continue
      this.#drop(mesh)
      this.meshes.delete(id)
    }
    for (const id of ids) {
      if (this.meshes.has(id)) continue
      const n = kind === "churn" ? 2000 : ids.length
      const [x, y, z] = slot(kind === "churn" ? id % 2000 : id, n, center)
      const mesh =
        kind === "churn"
          ? new Mesh(new BoxGeometry(0.3, 0.3, 0.3), new MeshBasicMaterial({ color: "#5fb878" }))
          : new Mesh(box, paint)
      mesh.position.set(x, y, z)
      mesh.userData.base = y
      mesh.userData.id = id
      mesh.userData.own = kind === "churn"
      this.meshes.set(id, mesh)
      this.group.add(mesh)
    }
  }

  wave(time) {
    for (const mesh of this.meshes.values())
      mesh.position.y = mesh.userData.base + Math.sin(time * 3 + mesh.userData.id * 0.1) * 0.6
  }

  #drop(mesh) {
    this.group.remove(mesh)
    if (mesh.userData.own) {
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
  }
}

/** Mount once inside the Canvas. Shows nothing while the mode is "off". */
export function StressLayer(props) {
  const s = props.stress
  const three = useThree()
  const plain = new Imperative()
  s.group = plain.group
  let last
  useFrame(({ time: elapsed }) => {
    const m = s.mode()
    s.renderer = three.renderer
    // A new phase starts from an empty imperative group.
    if (m !== last) {
      plain.clear()
      last = m
    }
    if (m.kind === "off") return
    const start = performance.now()
    if (m.imperative) {
      if (m.kind === "reactive") {
        plain.sync("reactive", s.items(), s.center)
        plain.wave(elapsed)
      } else if (m.kind === "churn") {
        m.step?.()
        plain.sync("churn", s.items(), s.center)
      }
    } else if (m.kind === "reactive") {
      s.setTime(elapsed)
      flush()
    } else if (m.kind === "churn") {
      m.step?.()
      flush()
    }
    if (m.kind !== "async") s.updates.push(performance.now() - start)
  })
  return (
    <>
      <primitive object={plain.group} />
      <Show when={!s.mode().imperative && s.mode().kind === "reactive"}>
        <Reactive stress={s} />
      </Show>
      <Show when={!s.mode().imperative && s.mode().kind === "churn"}>
        <Churn stress={s} />
      </Show>
      <Show when={!s.mode().imperative && s.mode().kind === "async"}>
        <Async stress={s} />
      </Show>
    </>
  )
}

/** The imperative twin of the async case: a Promise per chunk, a mesh on arrival. */
export async function imperativeAsync(group, ids, center) {
  const settled = []
  let errors = 0
  const start = performance.now()
  await Promise.all(
    ids.map(async (id) => {
      const [x, y, z] = slot(id, ids.length, center)
      const holder = new Mesh(box, proxy)
      holder.position.set(x, y, z)
      group.add(holder)
      try {
        await loadChunk(id)
        holder.material = paint
        holder.position.y = y + 1
        settled.push(performance.now() - start)
      } catch {
        holder.material = failed
        holder.position.y = y + 1
        errors++
      }
    }),
  )
  return { settled, errors, clear: () => group.clear() }
}
