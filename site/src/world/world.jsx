// The live world on the landing page. Before Play it is the generated terrain
// with nothing loaded from the network; Play loads Loro, joins a room, and
// locks the pointer for flying and editing.
import { createSignal, Errored, For, onCleanup, Show } from "solid-js"
import { Canvas } from "@solid-tiga/web"
import { useFrame, useThree } from "solid-tiga"
import { Fog, PerspectiveCamera, Vector2 } from "three"
import { BLOCKS, ROOMS } from "../../worker/protocol.ts"
import { COLORS, HOTBAR } from "./blocks.ts"
import { VoxelWorld } from "./engine.ts"
import { blockMaterial } from "./textures.ts"

const SKY = "#9cc8ef"

function Voxels(props) {
  const three = useThree()
  const { scene } = three
  const size = new Vector2()
  // Only the far edge fades, where chunks stream in and out.
  scene.fog = new Fog(SKY, 170, 225)
  onCleanup(() => (scene.fog = null))
  useFrame(({ delta }) => {
    props.world.update(delta)
    props.net()?.flush(performance.now(), props.world.pose)
    const renderer = three.renderer
    if (renderer) props.onRenderer(renderer)
    const virtual = props.virtual()
    // V hides the virtualized path; its passes stop too, so the comparison is fair.
    if (virtual && renderer && props.world.virtual) {
      renderer.getDrawingBufferSize(size)
      virtual.update(renderer, props.camera, size.x, size.y, scene.fog)
    }
  })
  return (
    <>
      <primitive object={props.world.group} />
      <Show when={props.virtual()}>{(virtual) => <primitive object={virtual().mesh} />}</Show>
    </>
  )
}

const kb = (n) => (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`)
const rgb = ([r, g, b]) => `rgb(${r * 255} ${g * 255} ${b * 255})`

export function World() {
  const camera = new PerspectiveCamera(70, 16 / 9, 0.1, 400)
  const world = new VoxelWorld(camera, blockMaterial())
  const [net, setNet] = createSignal()
  const [room, setRoom] = createSignal(ROOMS[0])
  const [status, setStatus] = createSignal("offline")
  const [reason, setReason] = createSignal("")
  const [role, setRole] = createSignal()
  const [players, setPlayers] = createSignal(new Set())
  const [locked, setLocked] = createSignal(false)
  const [selected, setSelected] = createSignal(1)
  const [flying, setFlying] = createSignal(false)
  const [notice, setNotice] = createSignal("")
  const [stats, setStats] = createSignal({
    fps: 0,
    triangles: 0,
    chunks: 0,
    pending: 0,
    edits: 0,
    inRate: 0,
    outRate: 0,
  })
  let host
  let dags
  let renderer
  const [virtual, setVirtual] = createSignal()
  const [virtualOn, setVirtualOn] = createSignal(true)
  let culled = { drawnA: 0, drawnB: 0, occluded: 0 }
  const [occlusionOn, setOcclusionOn] = createSignal(true)

  /** The cluster DAG workers start with Play, so a visitor who only reads the docs never runs them. */
  async function startDags() {
    if (dags) return
    const [{ DagPool }, { ClusterArena }, { VirtualGeometry }] = await Promise.all([
      import("./pool.ts"),
      import("./arena.ts"),
      import("./virtual.ts"),
    ])
    if (dags) return
    dags = new DagPool()
    // The virtualized path needs compute and storage buffers in the vertex
    // stage: WebGPU only. Elsewhere, or with ?virtual=0, the DAGs are still
    // built (for the stats) and the greedy meshes keep drawing.
    const wanted = new URLSearchParams(location.search).get("virtual") !== "0"
    const arena = renderer?.backend?.isWebGPUBackend && wanted ? new ClusterArena() : undefined
    if (arena) setVirtual(new VirtualGeometry(arena))
    const origins = new Map()
    world.onVolume = (key, volume, priority, origin) => {
      // The blocks changed: draw the new greedy mesh until the new DAG is in.
      arena?.remove(key)
      world.setResident(key, false)
      origins.set(key, origin)
      dags.submit(key, volume, priority)
    }
    world.onUnload = (key) => {
      dags.drop(key)
      arena?.remove(key)
      origins.delete(key)
    }
    dags.onBuilt = (key, dag) => {
      const origin = origins.get(key)
      if (arena && origin) world.setResident(key, arena.insert(key, origin, dag))
    }
    world.remeshAll()
  }

  // Stats twice a second; frame counting rides on requestAnimationFrame.
  let frames = 0
  let lastTraffic = { bytesIn: 0, bytesOut: 0 }
  let raf = requestAnimationFrame(function count() {
    frames++
    raf = requestAnimationFrame(count)
  })
  const timer = setInterval(() => {
    const s = world.stats()
    if (virtual() && renderer && world.virtual)
      void virtual()
        .stats(renderer)
        .then((counts) => (culled = counts))
        .catch(() => {})
    const traffic = net()?.traffic ?? { bytesIn: 0, bytesOut: 0 }
    setStats({
      fps: frames * 2,
      triangles: s.triangles,
      chunks: s.meshed,
      pending: s.pending,
      edits: s.edits,
      inRate: (traffic.bytesIn - lastTraffic.bytesIn) * 2,
      outRate: (traffic.bytesOut - lastTraffic.bytesOut) * 2,
      dag: dags?.stats(),
      virtual: virtual() && {
        ...virtual().arena.stats(),
        ...culled,
        on: virtualOn(),
        occlusion: occlusionOn(),
      },
      resident: s.resident,
    })
    lastTraffic = { ...traffic }
    frames = 0
  }, 500)

  world.onEdit = (edit) => net()?.edit(edit)

  async function play() {
    if (net()) {
      net().connect()
      host?.requestPointerLock()
      return
    }
    setStatus("loading")
    host?.requestPointerLock()
    void startDags()
    const { Net } = await import("./net.ts")
    const joined = await Net.join(room(), {
      status(next, why) {
        setStatus(next)
        setReason(why ?? "")
        if (next === "closed") {
          world.canEdit = false
          world.clearAvatars()
          setPlayers(new Set())
          setRole(undefined)
        }
      },
      welcome(w) {
        setRole(w.role)
        world.canEdit = w.role === "player"
        setPlayers(new Set(w.players.map((p) => p.id)))
        for (const p of w.players) if (p.pose) world.setAvatar(p.id, p.pose)
      },
      blocks: (changes) => world.setBlocks(changes),
      replaced: (all) => world.replaceBlocks(all),
      pose(id, pose) {
        world.setAvatar(id, pose)
        if (!players().has(id)) setPlayers(new Set([...players(), id]))
      },
      leave(id) {
        world.removeAvatar(id)
        const next = new Set(players())
        next.delete(id)
        setPlayers(next)
      },
      notice(n) {
        setNotice(n.message)
        setTimeout(() => setNotice(""), 6000)
      },
    })
    setNet(joined)
  }

  function switchRoom(name) {
    setRoom(name)
    const current = net()
    if (!current) return
    current.dispose()
    setNet(undefined)
    world.replaceBlocks([])
    world.clearAvatars()
    setStatus("offline")
    void play()
  }

  const onKey = (down) => (event) => {
    if (!locked()) return
    if (down) world.keys.add(event.code)
    else world.keys.delete(event.code)
    const digit = /^Digit([1-8])$/.exec(event.code)
    if (down && digit) {
      world.selected = HOTBAR[Number(digit[1]) - 1]
      setSelected(world.selected)
    }
    if (down && event.code === "KeyO" && !event.repeat && virtual()) {
      virtual().occlusion = !virtual().occlusion
      setOcclusionOn(virtual().occlusion)
    }
    if (down && event.code === "KeyV" && !event.repeat && virtual()) {
      world.virtual = !world.virtual
      setVirtualOn(world.virtual)
      virtual().mesh.visible = world.virtual
    }
    if (down && event.code === "KeyF" && !event.repeat) {
      world.flying = !world.flying
      setFlying(world.flying)
    }
    if (event.code === "Space") event.preventDefault()
  }
  const keydown = onKey(true)
  const keyup = onKey(false)
  const move = (event) => locked() && world.look(event.movementX, event.movementY)
  const lockChange = () => {
    setLocked(document.pointerLockElement === host)
    if (!locked()) world.keys.clear()
  }
  const wheel = (event) => {
    if (!locked()) return
    const i =
      (HOTBAR.indexOf(world.selected) + Math.sign(event.deltaY) + HOTBAR.length) % HOTBAR.length
    world.selected = HOTBAR[i]
    setSelected(world.selected)
  }
  window.addEventListener("keydown", keydown)
  window.addEventListener("keyup", keyup)
  window.addEventListener("mousemove", move)
  document.addEventListener("pointerlockchange", lockChange)
  onCleanup(() => {
    window.removeEventListener("keydown", keydown)
    window.removeEventListener("keyup", keyup)
    window.removeEventListener("mousemove", move)
    document.removeEventListener("pointerlockchange", lockChange)
    clearInterval(timer)
    cancelAnimationFrame(raf)
    net()?.dispose()
    dags?.dispose()
    virtual()?.dispose()
    world.dispose()
  })

  return (
    <div
      class="world-view block"
      ref={(node) => (host = node)}
      onMouseDown={(event) => {
        if (locked()) world.click(event.button)
        else if (net()?.open) host.requestPointerLock()
      }}
      onContextMenu={(event) => event.preventDefault()}
      onWheel={wheel}
    >
      <Errored
        fallback={(error) => (
          <div class="no-gpu">
            <b>This world needs WebGPU.</b>
            <span>{String(error()?.message ?? error())}</span>
          </div>
        )}
      >
        <Canvas camera={camera} background={SKY} flat aria-label="Live block world">
          <Voxels
            world={world}
            net={net}
            virtual={virtual}
            camera={camera}
            onRenderer={(r) => (renderer = r)}
          />
        </Canvas>
      </Errored>

      <Show when={locked()}>
        <div class="crosshair" aria-hidden="true" />
      </Show>

      <div class="hud stat">
        <div>
          {room()} · {status() === "open" ? (role() ?? "joining") : status()}
          <Show when={status() === "open"}> · {players().size + 1} online</Show>
        </div>
        <div>
          {flying() ? "flying · " : ""}
          {stats().fps} fps · {(stats().triangles / 1000).toFixed(0)}k tris · {stats().chunks}{" "}
          chunks
          <Show when={stats().pending > 0}> · {stats().pending} queued</Show>
        </div>
        <Show when={stats().dag}>
          {(dag) => (
            <div>
              DAG {dag().chunks} chunks · {dag().clusters} clusters ·{" "}
              {(dag().sourceTriangles / 1000).toFixed(0)}k →{" "}
              {(dag().coarsestTriangles / 1000).toFixed(0)}k tris · {dag().buildMs.toFixed(0)}{" "}
              ms/chunk · {dag().inFlight}/{dag().workers} workers
              <Show when={dag().queued > 0}> · {dag().queued} queued</Show>
            </div>
          )}
        </Show>
        <Show when={stats().virtual}>
          {(v) => (
            <div>
              {v().on ? "virtual" : "virtual off (V)"} · {v().drawnA + v().drawnB} clusters drawn
              {v().drawnB > 0 ? ` (${v().drawnB} newly visible)` : ""} ·{" "}
              {v().occlusion ? `${v().occluded} hidden by Hi-Z` : "occlusion off (O)"} ·{" "}
              {stats().resident} chunks resident · {(v().bytes / 1048576).toFixed(1)}/
              {(v().capacityBytes / 1048576).toFixed(0)} MB
              <Show when={v().rejected > 0}> · {v().rejected} did not fit</Show>
            </div>
          )}
        </Show>
        <Show when={net()}>
          <div>
            Loro ↓ {kb(stats().inRate)}/s ↑ {kb(stats().outRate)}/s · {stats().edits} edited blocks
          </div>
        </Show>
      </div>

      <Show when={notice()}>
        <div class="notice">{notice()}</div>
      </Show>

      <Show when={!locked()}>
        <div class="overlay">
          <div class="panel block">
            <label>
              Room{" "}
              <select onChange={(event) => switchRoom(event.currentTarget.value)}>
                <For each={ROOMS}>{(name) => <option value={name}>{name}</option>}</For>
              </select>
            </label>
            <button
              class="play"
              type="button"
              onClick={() => void play()}
              disabled={status() === "loading"}
            >
              {status() === "loading" ? "Loading…" : net()?.open ? "Resume" : "Play"}
            </button>
            <Show when={reason() && status() === "closed"}>
              <p class="reason">Disconnected: {reason()}</p>
            </Show>
            <p class="keys">
              Click to look · WASD walk · Space jump · Shift run · F fly (Space up, Shift down) · V
              virtualized on/off · O occlusion on/off · Left break · Right place · 1–8 or wheel
              block · Esc release
            </p>
            <Show when={role() === "spectator"}>
              <p class="reason">
                The room is full: you are watching. Edits come back when a slot frees up.
              </p>
            </Show>
          </div>
        </div>
      </Show>

      <Show when={role() === "player"}>
        <div class="hotbar">
          <For each={HOTBAR}>
            {(id, i) => (
              <span
                class={`slot${selected() === id ? " on" : ""}`}
                title={BLOCKS[id]}
                style={{ background: rgb(COLORS[id]) }}
              >
                {i() + 1}
              </span>
            )}
          </For>
        </div>
      </Show>
    </div>
  )
}
