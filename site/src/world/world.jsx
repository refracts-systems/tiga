// The live world on the landing page. Before Play it is the generated terrain
// with nothing loaded from the network; Play loads Loro, joins a room, and
// locks the pointer for flying and editing. The benchmark scenarios drive the
// same world without the pointer lock.
import { createSignal, Errored, For, onCleanup, Show } from "solid-js"
import { Canvas } from "@solid-tiga/web"
import { useFrame, useThree } from "solid-tiga"
import { Fog, PerspectiveCamera, Vector2 } from "three"
import { BLOCKS, ROOMS } from "../../worker/protocol.ts"
import { COLORS, HOTBAR } from "./blocks.ts"
import { VoxelWorld } from "./engine.ts"
import { FrameClock, frameReport } from "./measure.ts"
import { createStress, imperativeAsync, StressLayer } from "./stress.jsx"
import { blockMaterial } from "./textures.ts"

const SKY = "#9cc8ef"
/** GPU timestamps where the adapter has them; three drops the flag otherwise. Module scope: Canvas reads it once. */
const GL = { trackTimestamp: true }
const SCENARIOS = [
  ["cold-join", "Cold Join"],
  ["burst-edit", "Burst Edit"],
  ["flight-stream", "Flight + Stream"],
  ["steady-state", "Steady State"],
  ["reconnect", "Reconnect"],
  ["tiga-stress", "Tiga Stress"],
]
/** One clock for the page: it wraps requestAnimationFrame once. */
const clock = new FrameClock()

function Voxels(props) {
  const three = useThree()
  const { scene } = three
  const size = new Vector2()
  // Only the far edge fades, where chunks stream in and out.
  scene.fog = new Fog(SKY, 170, 225)
  onCleanup(() => (scene.fog = null))
  useFrame(({ delta }) => {
    props.drive()?.(Math.min(delta, 0.1))
    props.world.update(delta)
    props.net()?.flush(performance.now(), props.world.pose)
    const renderer = three.renderer
    if (renderer) {
      props.onRenderer(renderer)
      // The passes since the last resolve: one frame, or a few when a resolve was still pending.
      if (renderer.backend?.trackTimestamp)
        void Promise.all([
          renderer.resolveTimestampsAsync("render"),
          renderer.resolveTimestampsAsync("compute"),
        ]).then(([r, c]) => (clock.gpu = (r ?? 0) + (c ?? 0)))
    }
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
      <StressLayer stress={props.stress} />
    </>
  )
}

const kb = (n) => (n < 1024 ? `${Math.round(n)} B` : `${(n / 1024).toFixed(1)} KB`)
const ms = (n) => (n === undefined ? "n/a" : `${n.toFixed(1)} ms`)
const rgb = ([r, g, b]) => `rgb(${r * 255} ${g * 255} ${b * 255})`

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }))
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function World() {
  clock.install()
  const camera = new PerspectiveCamera(70, 16 / 9, 0.1, 400)
  const stress = createStress()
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
    blockRate: 0,
  })
  let host
  let dags
  let renderer
  const [virtual, setVirtual] = createSignal()
  const [virtualOn, setVirtualOn] = createSignal(true)
  let culled = { drawnA: 0, drawnB: 0, occluded: 0, triangles: 0 }
  const [occlusionOn, setOcclusionOn] = createSignal(true)
  /** Blocks changed by the room, for bytes per block. */
  let changedBlocks = 0
  const synced = new Set()
  const [drive, setDrive] = createSignal()
  const [running, setRunning] = createSignal()
  const [progress, setProgress] = createSignal("")
  const [results, setResults] = createSignal([])
  const [details, setDetails] = createSignal(false)
  let abort

  /** The cluster DAG workers start with Play, so a visitor who only reads the docs never runs them. */
  let starting
  const startDags = () => (starting ??= startDagsOnce())
  async function startDagsOnce() {
    // The renderer exists after the Canvas's first frame; a Cold Join run can get here sooner.
    const ready = () => renderer !== undefined
    for (let i = 0; !ready() && i < 200; i++) await new Promise((r) => setTimeout(r, 25))
    const [{ DagPool }, { ClusterArena }, { VirtualGeometry }] = await Promise.all([
      import("./pool.ts"),
      import("./arena.ts"),
      import("./virtual.ts"),
    ])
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

  /** The world in numbers, for the HUD and the scenarios. */
  function snapshot() {
    const s = world.stats()
    const d = dags?.stats()
    const v = virtual()?.arena.stats()
    const traffic = net()?.traffic ?? { bytesIn: 0, bytesOut: 0 }
    return {
      pending: s.pending,
      meshed: s.meshed,
      resident: s.resident,
      dagQueued: d?.queued ?? 0,
      dagInFlight: d?.inFlight ?? 0,
      virtual: Boolean(virtual() && world.virtual),
      greedyTriangles: s.triangles,
      clusterTriangles: culled.triangles,
      sourceTriangles: d?.sourceTriangles ?? 0,
      clusters: d?.clusters ?? 0,
      arenaBytes: v?.bytes ?? 0,
      arenaCapacity: v?.capacityBytes ?? 0,
      rejected: v?.rejected ?? 0,
      cancelled: d?.cancelled ?? 0,
      bytesIn: traffic.bytesIn,
      bytesOut: traffic.bytesOut,
    }
  }

  // Stats twice a second, from the frame clock's last half second.
  let lastTraffic = { bytesIn: 0, bytesOut: 0 }
  let lastChanged = 0
  let recording = clock.record()
  const timer = setInterval(() => {
    const frames = frameReport(recording.stop())
    recording = clock.record()
    const s = world.stats()
    if (virtual() && renderer && world.virtual)
      void virtual()
        .stats(renderer)
        .then((counts) => (culled = counts))
        .catch(() => {})
    const traffic = net()?.traffic ?? { bytesIn: 0, bytesOut: 0 }
    const dag = dags?.stats()
    const drawn = (virtual() && world.virtual ? culled.triangles : 0) + s.triangles
    setStats({
      fps: Math.round(frames.fps),
      p95: frames.interval.p95,
      cpu: frames.cpu.p50,
      gpu: frames.gpu?.p50,
      hitches: clock.hitches,
      triangles: s.triangles,
      drawn,
      active: dag?.sourceTriangles ? (100 * drawn) / dag.sourceTriangles : undefined,
      chunks: s.meshed,
      pending: s.pending,
      edits: s.edits,
      inRate: (traffic.bytesIn - lastTraffic.bytesIn) * 2,
      outRate: (traffic.bytesOut - lastTraffic.bytesOut) * 2,
      blockRate: (changedBlocks - lastChanged) * 2,
      rtt: net()?.open ? net().rtt : undefined,
      dag,
      virtual: virtual() && {
        ...virtual().arena.stats(),
        ...culled,
        on: virtualOn(),
        occlusion: occlusionOn(),
      },
      resident: s.resident,
    })
    lastTraffic = { ...traffic }
    lastChanged = changedBlocks
  }, 500)

  world.onEdit = (edit) => net()?.edit(edit)

  /** Join the room. `lock` grabs the pointer for playing; the scenarios leave it free. */
  async function play(lock = true) {
    if (net()) {
      net().connect()
      if (lock) host?.requestPointerLock()
      return net()
    }
    setStatus("loading")
    if (lock) host?.requestPointerLock()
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
      blocks(changes) {
        changedBlocks += changes.length
        world.setBlocks(changes)
      },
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
      synced(sync) {
        for (const listener of synced) listener(sync)
      },
    })
    setNet(joined)
    return joined
  }

  /** Resolves once the room's socket is open (or rejects after 15 s). */
  async function joinOpen() {
    const joined = await play(false)
    const start = performance.now()
    while (!joined.open) {
      if (status() === "closed" && performance.now() - start > 1000)
        throw new Error(`could not join: ${reason() || "closed"}`)
      if (performance.now() - start > 15_000) throw new Error("could not join: timed out")
      await new Promise((r) => setTimeout(r, 50))
    }
    return joined
  }

  const bench = {
    world,
    clock,
    snapshot,
    start: startDags,
    join: joinOpen,
    net,
    room,
    players: () => players().size + 1,
    get drive() {
      return drive()
    },
    set drive(fn) {
      setDrive(() => fn)
    },
    synced,
    adapter() {
      const info = renderer?.backend?.adapter?.info
      return info
        ? [info.vendor, info.architecture, info.description].filter(Boolean).join(" ")
        : "unknown"
    },
    virtualAvailable: () => Boolean(virtual()),
    occlusion: () => Boolean(virtual()?.occlusion),
    stress,
    imperativeAsync: (ids) => imperativeAsync(stress.group, ids, stress.center),
  }

  async function runScenario(name) {
    if (running()) return
    if (name === "cold-join") {
      // Cold means a fresh page: wasm, workers and shaders all start from nothing.
      const url = new URL(location.href)
      url.searchParams.set("bench", "cold-join")
      location.href = url.toString()
      return
    }
    document.exitPointerLock()
    setRunning(name)
    setProgress("Starting…")
    abort = new AbortController()
    try {
      const { RUN } = await import("./scenarios.ts")
      const report = await RUN[name](bench, { signal: abort.signal, progress: setProgress })
      setResults([...results(), report])
    } catch (error) {
      setResults([
        ...results(),
        {
          scenario: name,
          error: abort.signal.aborted ? "cancelled" : String(error?.message ?? error),
        },
      ])
    } finally {
      bench.drive = undefined
      world.flying = flying()
      setRunning(undefined)
      setProgress("")
    }
  }

  // ?bench=cold-join: the page was reloaded for a Cold Join run.
  if (new URLSearchParams(location.search).get("bench") === "cold-join") {
    const url = new URL(location.href)
    url.searchParams.delete("bench")
    history.replaceState(null, "", url)
    setRunning("cold-join")
    setProgress("Cold Join · starting")
    abort = new AbortController()
    // Wait one frame so the Canvas has its renderer before the DAG workers start.
    requestAnimationFrame(
      () =>
        void import("./scenarios.ts")
          .then(({ RUN }) =>
            RUN["cold-join"](bench, { signal: abort.signal, progress: setProgress }),
          )
          .then((report) => setResults([...results(), report]))
          .catch((error) =>
            setResults([
              ...results(),
              { scenario: "cold-join", error: String(error?.message ?? error) },
            ]),
          )
          .finally(() => {
            bench.drive = undefined
            world.flying = flying()
            setRunning(undefined)
            setProgress("")
          }),
    )
  }

  const resultsJson = () => JSON.stringify(results(), null, 2)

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
    // H opens the full stats, whether or not the pointer is locked.
    if (
      down &&
      event.code === "KeyH" &&
      !event.repeat &&
      !event.target?.closest?.("input, select, textarea")
    )
      setDetails(!details())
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
    recording.stop()
    abort?.abort()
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
        if (running()) return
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
        <Canvas camera={camera} background={SKY} flat gl={GL} aria-label="Live block world">
          <Voxels
            world={world}
            net={net}
            virtual={virtual}
            drive={drive}
            stress={stress}
            camera={camera}
            onRenderer={(r) => (renderer = r)}
          />
        </Canvas>
      </Errored>

      <Show when={locked()}>
        <div class="crosshair" aria-hidden="true" />
      </Show>

      <div class={`hud${details() ? " open" : ""}`}>
        <div class="hud-room">
          <i class={`dot ${status()}`} aria-hidden="true" />
          <b>{room()}</b>
          <span>
            {status() === "open" ? (role() ?? "joining") : status()}
            <Show when={status() === "open"}>
              {" "}
              · {players().size + 1} online
              <Show when={stats().rtt !== undefined}> · {stats().rtt?.toFixed(0)} ms</Show>
            </Show>
            {flying() ? " · flying" : ""}
          </span>
        </div>
        <div class="tiles stat">
          <div class={stats().fps < 50 ? "warn" : ""}>
            <b>{stats().fps}</b>
            <small>fps</small>
          </div>
          <div>
            <b>{stats().p95?.toFixed(1) ?? "–"}</b>
            <small>p95 ms</small>
          </div>
          <div>
            <b>{stats().gpu?.toFixed(1) ?? "n/a"}</b>
            <small>gpu ms</small>
          </div>
          <div>
            <b>{(stats().drawn / 1000).toFixed(0)}k</b>
            <small>
              {stats().active !== undefined ? `tris · ${stats().active.toFixed(1)}%` : "tris"}
            </small>
          </div>
        </div>
        <Show when={details()}>
          <dl class="hud-details stat">
            <dt>frame</dt>
            <dd>
              cpu {ms(stats().cpu)} · {stats().hitches ?? 0} hitches &gt;40 ms
            </dd>
            <dt>world</dt>
            <dd>
              {stats().chunks} chunks
              <Show when={stats().pending > 0}> · {stats().pending} queued</Show>
              <Show when={stats().dag}>
                {" "}
                · {((stats().dag?.sourceTriangles ?? 0) / 1e6).toFixed(1)}M source tris
              </Show>
            </dd>
            <Show when={stats().dag}>
              {(dag) => (
                <>
                  <dt>DAG</dt>
                  <dd>
                    {dag().clusters} clusters · {dag().buildMs.toFixed(0)} ms/chunk
                  </dd>
                  <dt>Promises</dt>
                  <dd>
                    {dag().inFlight}/{dag().workers} in flight · peak {dag().peakInFlight}
                    <Show when={dag().queued > 0}> · {dag().queued} queued</Show>
                    <Show when={dag().cancelled > 0}> · {dag().cancelled} cancelled</Show>
                  </dd>
                </>
              )}
            </Show>
            <Show when={stats().virtual}>
              {(v) => (
                <>
                  <dt>virtual</dt>
                  <dd>
                    {v().on ? "" : "off (V) · "}
                    {v().drawnA + v().drawnB} clusters
                    {v().drawnB > 0 ? ` · ${v().drawnB} new` : ""} ·{" "}
                    {v().occlusion ? `${v().occluded} hidden by Hi-Z` : "occlusion off (O)"}
                  </dd>
                  <dt>VRAM</dt>
                  <dd>
                    {(v().bytes / 1048576).toFixed(1)} / {(v().capacityBytes / 1048576).toFixed(0)}{" "}
                    MB · {stats().resident} chunks resident
                    <Show when={v().rejected > 0}> · {v().rejected} did not fit</Show>
                  </dd>
                </>
              )}
            </Show>
            <Show when={!virtual() && stats().dag}>
              <dt>render</dt>
              <dd>fallback: greedy meshes</dd>
            </Show>
            <Show when={net()}>
              <dt>Loro</dt>
              <dd>
                ↓ {kb(stats().inRate)}/s ↑ {kb(stats().outRate)}/s · {stats().blockRate} blocks/s ·{" "}
                {stats().edits} edited
              </dd>
            </Show>
          </dl>
        </Show>
        <div class="hud-hint">{details() ? "H less" : "H details"}</div>
        <Show when={running()}>
          <div class="bench-running stat">{progress()}</div>
        </Show>
      </div>

      <Show when={notice()}>
        <div class="notice">{notice()}</div>
      </Show>

      <Show when={running()}>
        <button class="bench-cancel" type="button" onClick={() => abort?.abort()}>
          Cancel run
        </button>
      </Show>

      <Show when={!locked() && !running()}>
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
              virtualized on/off · O occlusion on/off · H stats · Left break · Right place · 1–8 or
              wheel block · Esc release
            </p>
            <Show when={role() === "spectator"}>
              <p class="reason">
                The room is full: you are watching. Edits come back when a slot frees up.
              </p>
            </Show>
            <div class="bench">
              <span>Benchmark</span>
              <For each={SCENARIOS}>
                {(s) => (
                  <button type="button" onClick={() => void runScenario(s[0])}>
                    {s[1]}
                  </button>
                )}
              </For>
            </div>
            <Show when={results().length > 0}>
              <div class="bench-results">
                <For each={results()}>
                  {(r) => (
                    <div>
                      {r.scenario}:{" "}
                      {r.error
                        ? r.error
                        : `${r.frames.fps} fps · p95 ${r.frames.interval.p95} ms · ${r.frames.hitches} hitches${r.hidden ? " · INVALID (tab hidden)" : ""}`}
                    </div>
                  )}
                </For>
                <div class="bench-actions">
                  <button
                    type="button"
                    onClick={() => void navigator.clipboard.writeText(resultsJson())}
                  >
                    Copy JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => download(`tiga-world-bench-${Date.now()}.json`, resultsJson())}
                  >
                    Save JSON
                  </button>
                </div>
              </div>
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
