import { indentWithTab } from "@codemirror/commands"
import { javascript } from "@codemirror/lang-javascript"
import { setDiagnostics } from "@codemirror/lint"
import { EditorState, Prec } from "@codemirror/state"
import { EditorView, keymap } from "@codemirror/view"
import { basicSetup } from "codemirror"
import { refused } from "../stage/refused.mjs"
import { theme } from "./theme.js"

const pause = 700

export function mountEditor(root) {
  const { example, levels, options } = JSON.parse(root.querySelector("script").textContent)
  const find = (selector) => root.querySelector(selector)
  const status = find("[data-out='status']")
  const problem = find(".problem")
  const place = find(".view")
  const tabs = find(".file-tabs")

  let level
  let files
  let shown
  let frame
  let healthy = false
  let jump
  let last
  let timer
  let rest
  let frames = 0
  let turn = 0

  const editor = new EditorView({ parent: find(".code") })

  // What you typed stays in this tab until you close it.
  const key = () => `tiga-play:${example}:${level.id}`
  function keep() {
    try {
      sessionStorage.setItem(key(), JSON.stringify(files))
    } catch {
      // Private windows can refuse. The editor works without it.
    }
  }
  function kept() {
    try {
      return JSON.parse(sessionStorage.getItem(key()))
    } catch {
      return null
    }
  }

  const stateFor = (path) =>
    EditorState.create({
      doc: files[path],
      extensions: [
        basicSetup,
        javascript({ jsx: true }),
        theme,
        // Escape, then Tab, leaves the editor.
        keymap.of([indentWithTab]),
        Prec.highest(keymap.of([{ key: "Mod-Enter", run: () => (run(), true) }])),
        EditorView.contentAttributes.of({ "aria-label": `Code of ${path.split("/").at(-1)}` }),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return
          files[path] = update.state.doc.toString()
          keep()
          clearTimeout(timer)
          timer = setTimeout(run, pause)
        }),
      ],
    })

  function open(path) {
    shown = path
    editor.setState(stateFor(path))
    for (const button of tabs.children) {
      button.setAttribute("aria-pressed", String(button.dataset.path === path))
    }
  }

  function complain(error) {
    healthy = false
    const { path, line, column } = error
    const name = path?.split("/").at(-1)
    problem.hidden = false
    problem.querySelector("span").textContent = line
      ? `${name}, line ${line}: ${error.message}`
      : error.message
    problem.querySelector("[data-go]").hidden = !line
    problem.querySelector("[data-anyway]").hidden = !refused(error.message)
    jump = () => {
      if (shown !== path) open(path)
      const at = Math.min(
        editor.state.doc.line(Math.min(line, editor.state.doc.lines)).from + column - 1,
        editor.state.doc.length,
      )
      editor.dispatch({ selection: { anchor: at }, scrollIntoView: true })
      editor.focus()
    }
    if (line && shown === path) {
      const { from, to } = editor.state.doc.line(Math.min(line, editor.state.doc.lines))
      editor.dispatch(
        setDiagnostics(editor.state, [{ from, to, severity: "error", message: error.message }]),
      )
    }
    status.textContent = "Stopped at an error"
  }

  /** A fresh page, because an error can leave Solid halted in the old one. */
  function fresh() {
    frame?.remove()
    frame = document.createElement("iframe")
    frame.title = "The scene this code draws"
    frame.src = "/play/frame/"
    const ready = new Promise((resolve) => {
      frame.addEventListener("tiga-ready", resolve, { once: true })
    })
    place.append(frame)
    return ready
  }

  async function run() {
    clearTimeout(timer)
    const mine = ++turn
    status.textContent = last ? "Compiling" : "Loading the compiler"
    let bodies
    try {
      const { compileAll } = await import("./compile.js")
      bodies = await compileAll(files, options)
    } catch (error) {
      if (mine === turn) complain(error)
      return
    }
    if (mine !== turn) return
    editor.dispatch(setDiagnostics(editor.state, []))
    problem.hidden = true
    status.textContent = "Starting"
    frames = 0
    const { app, scene, needsGpu } = level
    last = { to: "tiga-play", bodies, app, scene, needsGpu }
    if (!frame?.isConnected || !healthy) await fresh()
    if (mine !== turn) return
    healthy = true
    frame.contentWindow.postMessage(last, location.origin)
  }

  addEventListener("message", ({ data, source, origin }) => {
    if (origin !== location.origin || data?.from !== "tiga-play") return
    if (source !== frame?.contentWindow) return
    if (data.type === "ready") frame.dispatchEvent(new Event("tiga-ready"))
    else if (data.type === "fail") complain(new Error(data.value))
    else if (data.type === "backend") {
      find("[data-out='backend']").textContent = data.value === "webgpu" ? "WebGPU" : "WebGL 2"
    } else if (data.type === "frame" && healthy) {
      find("[data-out='frames']").textContent =
        ++frames === 1 ? "1 frame drawn" : `${frames} frames drawn`
      status.textContent = "Drawing"
      clearTimeout(rest)
      rest = setTimeout(() => {
        if (healthy) status.textContent = "Resting: nothing changes, so nothing is drawn"
      }, 250)
    }
  })

  function show(id) {
    level = levels.find((one) => one.id === id) ?? levels[0]
    files = { ...level.files, ...kept() }
    for (const button of root.querySelectorAll("[data-level-button]")) {
      button.setAttribute("aria-pressed", String(button.dataset.levelButton === level.id))
    }
    tabs.replaceChildren(
      ...Object.keys(level.files).map((path) => {
        const button = document.createElement("button")
        button.textContent = path.split("/").at(-1)
        button.dataset.path = path
        button.addEventListener("click", () => open(path))
        return button
      }),
    )
    open(Object.keys(level.files)[0])
    problem.hidden = true
  }

  for (const button of root.querySelectorAll("[data-level-button]")) {
    button.addEventListener("click", () => {
      history.replaceState(null, "", `#${button.dataset.levelButton}`)
      show(button.dataset.levelButton)
      run()
    })
  }
  problem.querySelector("[data-go]").addEventListener("click", () => jump?.())
  problem.querySelector("[data-anyway]").addEventListener("click", async () => {
    // The frame shares this page's storage, where the record is.
    const { clearGpuResets } = await import("@solid-tiga/web")
    clearGpuResets()
    void run()
  })
  find("[data-run]").addEventListener("click", run)
  find("[data-reset]").addEventListener("click", () => {
    sessionStorage.removeItem(key())
    show(level.id)
    run()
  })
  show(location.hash.slice(1))
  if (kept()) {
    // It may hold an endless loop. Running it unasked would lock the page again.
    status.textContent = "Your changes are still here. Press Run to start them."
  } else if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    status.textContent = "Press Run to start. Your system asks for less motion."
  } else run()
}
