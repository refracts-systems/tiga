import { render } from "@solidjs/web"
import { createSignal, Errored, For } from "solid-js"
import { Vector3 } from "three"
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
      frame: live((three) => {
        view.classList.add("drawn")
        on.frame?.(three)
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
  const wire = stage.querySelector(".wire")
  const again = stage.querySelector("[data-again]")
  const out = (id) => stage.querySelector(`[data-out="${id}"]`)
  let level = "Start"
  let started = false
  let frames = 0
  let rest

  const say = (text) => {
    if (out("status").textContent !== text) out("status").textContent = text
  }
  const screen = player(view, {
    backend: (kind) => (out("backend").textContent = kind === "webgpu" ? "WebGPU" : "WebGL 2"),
    fail: (message) => say(message),
    frame(three) {
      out("frames").textContent = `${++frames} frames drawn`
      say("Drawing")
      clearTimeout(rest)
      rest = setTimeout(() => say("Resting: nothing changes, so nothing is drawn"), 250)
      if (level === "Start") join(three)
    },
  })

  // The line from the marked code to the object it moves.
  function join(three) {
    const mark = stage.querySelector('[data-level-files="Start"] mark')
    const object = three.scene.getObjectByProperty("isMesh", true)
    if (!mark || !object || !mark.offsetParent) return
    wire.removeAttribute("hidden")
    const box = wire.getBoundingClientRect()
    const from = mark.getBoundingClientRect()
    const to = view.getBoundingClientRect()
    const point = object.localToWorld(new Vector3(-0.5, 0, 0.25)).project(three.camera)
    const x = to.left - box.left + (to.width * (1 + point.x)) / 2
    const y = to.top - box.top + (to.height * (1 - point.y)) / 2
    const stacked = to.top >= from.bottom
    const startX = stacked ? from.left - box.left + 12 : from.right - box.left
    const startY = stacked ? from.bottom - box.top : from.top - box.top + from.height / 2
    const turn = stacked ? startX : Math.max(startX + 12, to.left - box.left + 18)
    wire.querySelector("path").setAttribute("d", `M${startX} ${startY}H${turn}V${y}H${x}`)
    wire.querySelector("circle").setAttribute("cx", String(x))
    wire.querySelector("circle").setAttribute("cy", String(y))
  }

  function start() {
    started = true
    frames = 0
    wire.setAttribute("hidden", "")
    again.textContent = "Run again"
    say("Starting")
    screen
      .play(`${name}/App`, `${name}/${level}`)
      .catch((error) => say(error instanceof Error ? error.message : String(error)))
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
  again.addEventListener("click", () => (started ? screen.again() : start()))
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
