// The demo app: one canvas, a demo picker, and each demo's DOM panel. Switching
// demos unmounts one Tiga subtree and mounts another, so the counters under the
// canvas also show disposal between demos.
import { createSignal, For, Show } from "solid-js"
import { render } from "@solidjs/web"
import * as compute from "./demos/compute.jsx"
import * as demand from "./demos/demand.jsx"
import * as drag from "./demos/drag.jsx"
import * as editor from "./demos/editor.jsx"
import * as error from "./demos/error.jsx"
import * as events from "./demos/events.jsx"
import * as extend from "./demos/extend.jsx"
import * as inspector from "./demos/inspector.jsx"
import * as list from "./demos/list.jsx"
import * as model from "./demos/model.jsx"
import * as parity from "./demos/parity.jsx"
import * as portal from "./demos/portal.jsx"
import * as mixed from "./demos/mixed.jsx"
import * as props from "./demos/props.jsx"
import * as shader from "./demos/shader.jsx"
import * as texture from "./demos/texture.jsx"
import * as viewer from "./demos/viewer.jsx"
import { Viewport } from "./viewport.jsx"

// ?webgl hides navigator.gpu, as a browser without WebGPU would, so the
// demos run on <Canvas fallback="webgl2">. It runs before any canvas starts.
if (new URLSearchParams(location.search).has("webgl")) {
  Object.defineProperty(navigator, "gpu", { value: undefined, configurable: true })
}

const demos = [
  props,
  list,
  texture,
  shader,
  compute,
  mixed,
  extend,
  events,
  model,
  portal,
  demand,
  inspector,
  parity,
  drag,
  editor,
  viewer,
  error,
]
const fromHash = () => demos.find((demo) => `#${demo.id}` === location.hash) ?? demos[0]

const [current, setCurrent] = createSignal(fromHash())
globalThis.addEventListener("hashchange", () => setCurrent(fromHash()))

function App() {
  return (
    <main class="app">
      <header>
        <h1>Tiga demos</h1>
        <nav>
          <For each={demos}>
            {(demo) => (
              <a href={`#${demo.id}`} aria-current={current() === demo ? "page" : undefined}>
                {demo.title}
              </a>
            )}
          </For>
        </nav>
      </header>
      <section class="stage">
        <Viewport label={current().title} canvas={current().canvas?.()}>
          <Show when={current()} keyed>
            {(demo) => <demo.Scene />}
          </Show>
        </Viewport>
        <aside>
          <h2>{current().title}</h2>
          <p>{current().summary}</p>
          <Show when={current()} keyed>
            {(demo) => <demo.Panel />}
          </Show>
        </aside>
      </section>
    </main>
  )
}

render(() => <App />, document.getElementById("app"))
