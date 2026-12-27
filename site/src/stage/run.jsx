import { clearGpuResets } from "@solid-tiga/web"
import { hasWebGPU } from "../surface.mjs"
import { draw } from "./draw.jsx"
import { refused } from "./refused.mjs"

const examples = import.meta.glob("../examples/*/*.jsx")
const load = async (name) => (await examples[`../examples/${name}.jsx`]()).default

// Over the picture, where you look: the readouts of a demo are below its code.
const reason = document.createElement("p")
reason.className = "refused"
reason.setAttribute("role", "alert")
reason.textContent =
  "The graphics card seems to have reset within the last hour, so this did not start. Trying again may freeze the screen for a few seconds."

const calm = matchMedia("(prefers-reduced-motion: reduce)")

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
    if (reason.parentNode === view) reason.remove()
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
  let failure
  let rest

  const say = (text) => {
    if (out("status").textContent !== text) out("status").textContent = text
  }
  const screen = player(view, {
    backend: (kind) => (out("backend").textContent = kind === "webgpu" ? "WebGPU" : "WebGL 2"),
    fail,
    frame() {
      out("frames").textContent = ++frames === 1 ? "1 frame drawn" : `${frames} frames drawn`
      say("Drawing")
      clearTimeout(rest)
      rest = setTimeout(() => say("Resting: nothing changes, so nothing is drawn"), 250)
    },
  })

  function fail(message) {
    failure = message
    if (!refused(message)) return say(message)
    view.append(reason)
    say("Not started (TIGA_E015)")
    again.textContent = "Try anyway"
  }
  async function start() {
    started = true
    frames = 0
    failure = undefined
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
    playing.catch((error) => fail(String(error?.message ?? error)))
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
    stage.querySelector("[data-edit]").hash = next
    start()
  }
  for (const button of stage.querySelectorAll("[data-level-button]")) {
    button.addEventListener("click", () => show(button.dataset.levelButton))
  }
  again.addEventListener("click", () => {
    if (refused(failure)) clearGpuResets()
    // After an error the canvas is gone, so there is nothing to run again in.
    if (started && inApp && !failure) screen.again()
    else start()
  })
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
  let failure
  let wait

  function fail(message) {
    failure = message
    if (!refused(message)) return void (status.textContent = message)
    view.append(reason)
    status.textContent = "" // no room beside the button, and the reason says it
    button.textContent = "Try anyway"
  }
  const screen = player(view, { fail })
  function update() {
    clearTimeout(wait)
    failure = undefined
    button.textContent = wanted === "running" ? "Stop" : "Run"
    status.textContent = ""
    if (wanted === "stopped" || !visible || !step) return screen.stop()
    screen.stop()
    // Scrolling past a step should not start it.
    wait = setTimeout(() => {
      screen.play(`first-scene/${step}`).catch((error) => fail(String(error?.message ?? error)))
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
    if (refused(failure)) clearGpuResets()
    else wanted = wanted === "running" ? "stopped" : "running"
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
