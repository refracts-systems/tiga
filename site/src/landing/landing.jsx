// The landing page: the world benchmark on top, what it measures under it,
// and the docs in the middle of the page below.
import { createSignal, For, onCleanup, Show } from "solid-js"
import { Install } from "./install.jsx"
import { World } from "../world/world.jsx"

const docs = [
  {
    href: "/docs/getting-started/",
    title: "Getting started",
    text: "Install, a first scene, the packages.",
  },
  {
    href: "/docs/r3f-port/",
    title: "Coming from R3F",
    text: "A typical R3F scene, ported line by line.",
  },
  { href: "/docs/web/", title: "<Canvas>", text: "WebGPU checks, props, events, demand mode." },
  {
    href: "/docs/architecture/",
    title: "Architecture",
    text: "Ownership-tree disposal, frame phases, workers.",
  },
  { href: "/docs/errors/", title: "Errors", text: "Every TIGA_E0xx code and its fix." },
  { href: "/docs/benchmarks/", title: "Benchmarks", text: "Tiga against R3F on the same scenes." },
]

const scenarios = [
  ["Cold join", "Time to first frame and to full detail, Promises in flight."],
  ["Burst edit", "30 simulated editors on one spot: hitches, merge time, edit-to-pixel latency."],
  [
    "Flight + stream",
    "Fast flight while the world changes: active triangles, VRAM, cancellations.",
  ],
  ["Steady state", "Still camera, distant edits: CPU and GPU time, Loro bytes."],
  ["Reconnect", "Drop for 30 s, come back: catch-up time, bytes, pop-in."],
  [
    "Tiga stress",
    "Reactive props on 10k meshes, keyed mount/unmount, async chunks in <Loading>: JSX vs plain three.js.",
  ],
]

/** Who is in the rooms right now, from /api/stats (cached 10 s at the edge). */
function RoomsLive() {
  const [rooms, setRooms] = createSignal()
  const load = () =>
    fetch("/api/stats")
      .then((r) => (r.ok ? r.json() : undefined))
      .then((stats) => setRooms(stats?.rooms))
      .catch(() => {})
  void load()
  const timer = setInterval(() => !document.hidden && void load(), 30_000)
  onCleanup(() => clearInterval(timer))
  return (
    <Show when={rooms()}>
      {(list) => (
        <ul class="rooms-live" aria-label="Rooms right now">
          <For each={list()}>
            {(r) => (
              <li class={r.players > 0 ? "live" : ""}>
                <i aria-hidden="true" />
                <b>{r.name}</b>
                <span>
                  {r.players} online · {r.editsPerMinute} edits/min
                </span>
              </li>
            )}
          </For>
        </ul>
      )}
    </Show>
  )
}

export function Landing() {
  return (
    <>
      <header class="bar">
        <a class="brand" href="/">
          TIGA
        </a>
        <nav>
          <a href="#world">World</a>
          <a href="/docs/getting-started/">Docs</a>
          <a href="/demos/">Demos</a>
          <a href="https://github.com/refracts-systems/tiga" rel="noopener">
            GitHub
          </a>
        </nav>
      </header>

      <section class="hero">
        <h1>three.js for Solid 2, WebGPU first</h1>
        <p>
          Tiga renders real three.js objects from Solid 2 JSX. No virtual scene graph, disposal by
          ownership, coded errors an agent can fix.
        </p>
        <Install />
      </section>

      <section id="world" class="world">
        <div class="world-head">
          <h2>Live collaborative world</h2>
          <p>
            A block world everyone on this page edits together. Edits sync as Loro CRDT updates
            through a Cloudflare Durable Object; the client draws it with virtualized geometry on
            WebGPU.
          </p>
          <RoomsLive />
        </div>
        <World />
      </section>

      <section class="measure">
        <div class="cols">
          <div>
            <h3>What it pushes</h3>
            <ul>
              <li>
                <b>Promises</b>: concurrent streaming, decode and GPU upload, with cancellation and
                backpressure.
              </li>
              <li>
                <b>WebGPU</b>: visibility buffer, Hi-Z occlusion, compute culling, indirect draws, a
                bounded GPU arena.
              </li>
              <li>
                <b>CRDT sync</b>: small deltas at a high rate, and a large snapshot on join.
              </li>
              <li>
                <b>Virtualized geometry</b>: only the clusters that reach a pixel are loaded and
                drawn.
              </li>
            </ul>
          </div>
          <div>
            <h3>Scenarios</h3>
            <table>
              <tbody>
                <For each={scenarios}>
                  {(row) => (
                    <tr>
                      <th>{row[0]}</th>
                      <td>{row[1]}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section class="docs-grid">
        <h2>DOCS</h2>
        <div class="cards">
          <For each={docs}>
            {(card) => (
              <a class="card block" href={card.href}>
                <b>{card.title}</b>
                <span>{card.text}</span>
              </a>
            )}
          </For>
        </div>
        <p class="more">
          <a class="button" href="/docs/getting-started/">
            Read the docs
          </a>
          <a class="button" href="/llms.txt">
            llms.txt for agents
          </a>
        </p>
      </section>

      <footer class="foot">
        MIT · <a href="https://github.com/refracts-systems/tiga">refracts-systems/tiga</a>
      </footer>
    </>
  )
}
