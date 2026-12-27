import { render } from "@solidjs/web"
import { createSignal, Errored, For } from "solid-js"
import { hasWebGPU } from "../surface.mjs"
import { connect } from "./canvas.jsx"

const examples = import.meta.glob("../examples/*/*.jsx")
const load = async (name) => (await examples[`../examples/${name}.jsx`]()).default

const calm = matchMedia("(prefers-reduced-motion: reduce)")

/** Draws `App`, with `Scene` inside when there is one, into `view`. Returns a stop function. */
async function draw(view, App, Scene, on) {
  await connect(on)
  const [run, setRun] = createSignal(0)
  // Solid empties the element it rendered into, and the still has to stay.
  const place = document.createElement("div")
  view.append(place)
  const unmount = render(
    () => (
      <Errored
        fallback={(error) => {
          on.fail(String(error()))
          return null
        }}
      >
        <App>{Scene && <For each={[run()]}>{() => <Scene />}</For>}</App>
      </Errored>
    ),
    place,
  )
  const stop = () => {
    unmount()
    place.remove()
  }
  return { stop, again: () => setRun((n) => n + 1) }
}

/**
 * Shows one example at a time in `view`. The still behind the canvas stays
 * until the first frame, and comes back when the example stops.
 */
function player(view, on = {}) {
  let current
  let turn = 0
  function stop() {
    turn++
    current?.stop()
    current = undefined
    view.classList.remove("drawn")
    document.body.style.cursor = ""
  }
  async function play(app, scene) {
    stop()
    const mine = turn
    const [App, Scene] = await Promise.all([load(app), scene && load(scene)])
    if (mine !== turn) return
    const live = (report) => (value) => {
      if (mine === turn) report?.(value)
    }
    const next = await draw(view, App, Scene, {
      backend: live(on.backend),
      fail: live(on.fail),
      frame: live(() => {
        view.classList.add("drawn")
        on.frame?.()
      }),
    })
    if (mine === turn) current = next
    else next.stop()
  }
  return { play, stop, again: () => current?.again() }
}

/** Calls `enter` when `element` comes on screen, and `leave` when it goes. */
function onScreen(element, enter, leave) {
  new IntersectionObserver(([entry]) => (entry.isIntersecting ? enter() : leave()), {
    rootMargin: "80px",
  }).observe(element)
}

export function mountStage(stage) {
  const name = stage.dataset.stage
  const view = stage.querySelector(".view")
  const again = stage.querySelector("[data-again]")
  const out = (id) => stage.querySelector(`[data-out="${id}"]`)
  // The levels share one App, so a new run can keep its canvas.
  const inApp = "app" in stage.dataset
  let level = stage.dataset.level
  let started = false
  let frames = 0
  let rest

  const say = (text) => {
    if (out("status").textContent !== text) out("status").textContent = text
  }
  const screen = player(view, {
    backend: (kind) => (out("backend").textContent = kind === "webgpu" ? "WebGPU" : "WebGL 2"),
    fail: (message) => say(message),
    frame() {
      out("frames").textContent = ++frames === 1 ? "1 frame drawn" : `${frames} frames drawn`
      say("Drawing")
      clearTimeout(rest)
      rest = setTimeout(() => say("Resting: nothing changes, so nothing is drawn"), 250)
    },
  })

  async function start() {
    started = true
    frames = 0
    const able = !stage.dataset.needsGpu?.includes(level) || (await hasWebGPU())
    if (!started) return
    if (!able) {
      screen.stop()
      return say("This one needs WebGPU, which this browser does not offer. The picture shows it.")
    }
    again.textContent = "Run again"
    say("Starting")
    const playing = inApp
      ? screen.play(`${name}/App`, `${name}/${level}`)
      : screen.play(`${name}/${level}`)
    playing.catch((error) => say(error instanceof Error ? error.message : String(error)))
  }
  function show(next) {
    level = next
    stage.dataset.level = next
    for (const button of stage.querySelectorAll("[data-level-button]")) {
      button.setAttribute("aria-pressed", String(button.dataset.levelButton === next))
    }
    for (const files of stage.querySelectorAll("[data-level-files]")) {
      files.hidden = files.dataset.levelFiles !== next
    }
    view.querySelector("img").src = `/stills/${name}-${next}.webp`
    start()
  }
  for (const button of stage.querySelectorAll("[data-level-button]")) {
    button.addEventListener("click", () => show(button.dataset.levelButton))
  }
  again.addEventListener("click", () => (started && inApp ? screen.again() : start()))
  if (calm.matches) {
    again.textContent = "Run"
    say("Paused, because your system asks for less motion")
  } else {
    onScreen(
      view,
      () => started || start(),
      () => {
        if (!started) return
        started = false
        screen.stop()
      },
    )
  }
}

export function mountSteps(root) {
  const view = root.querySelector(".view")
  const still = view.querySelector("img")
  const button = root.querySelector("[data-run]")
  const status = root.querySelector("[data-out]")
  const steps = [...root.querySelectorAll("[data-step]")]
  const links = [...root.querySelectorAll(".step-list a")]
  let wanted = calm.matches ? "stopped" : "running"
  let step
  let visible = false
  let wait

  const screen = player(view, { fail: (message) => (status.textContent = message) })
  function update() {
    clearTimeout(wait)
    button.textContent = wanted === "running" ? "Stop" : "Run"
    status.textContent = ""
    if (wanted === "stopped" || !visible || !step) return screen.stop()
    screen.stop()
    // Scrolling past a step should not start it.
    wait = setTimeout(() => {
      screen
        .play(`first-scene/${step}`)
        .catch((error) => (status.textContent = String(error?.message ?? error)))
    }, 220)
  }
  function locate() {
    const line = innerHeight * (innerWidth <= 900 ? 0.62 : 0.4)
    const current = steps.findLast((s) => s.getBoundingClientRect().top <= line) ?? steps[0]
    if (current.dataset.step === step) return
    step = current.dataset.step
    still.src = `/stills/first-scene-${step}.webp`
    links.forEach((link, i) => {
      if (steps[i] === current) link.setAttribute("aria-current", "step")
      else link.removeAttribute("aria-current")
    })
    update()
  }
  button.addEventListener("click", () => {
    wanted = wanted === "running" ? "stopped" : "running"
    update()
  })
  addEventListener("scroll", locate, { passive: true })
  onScreen(
    view,
    () => {
      visible = true
      update()
    },
    () => {
      visible = false
      update()
    },
  )
  locate()
}
