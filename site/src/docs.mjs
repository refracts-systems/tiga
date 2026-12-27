import { samples, stroke } from "./lessons.mjs"
const path = (points) => points.map(([x, y]) => [20 + x * 19.375, y + 18].join(",")).join(" ")
export function mountDocs() {
  const lab = document.querySelector(".lab")
  if (lab) {
    import("./lab.jsx")
      .then((m) => m.start(lab))
      .catch((error) => {
        document.querySelector("#backend").textContent = String(error)
      })
  }
  const stages = document.querySelectorAll("[data-stage]")
  const steps = document.querySelector(".steps")
  if (stages.length || steps) {
    import("./stage/run.jsx").then((m) => {
      stages.forEach(m.mountStage)
      if (steps) m.mountSteps(steps)
    })
  }
  for (const files of document.querySelectorAll(".files")) {
    const buttons = files.querySelectorAll("[data-file]")
    const panes = files.querySelectorAll(".snippet")
    buttons.forEach((button, i) =>
      button.addEventListener("click", () => {
        buttons.forEach((other, j) => other.setAttribute("aria-pressed", String(i === j)))
        panes.forEach((pane, j) => (pane.hidden = i !== j))
      }),
    )
  }
  const tabs = [...document.querySelectorAll("[data-read]")]
  if (tabs.length) {
    const show = (mode) => {
      const { points, kept, calls } = stroke(mode)
      for (const btn of tabs) btn.setAttribute("aria-pressed", String(btn.dataset.read === mode))
      document.querySelector("#original").setAttribute("points", path(samples))
      document.querySelector("#stroke").setAttribute("points", path(points))
      for (const handler of document.querySelectorAll("[data-handler]")) {
        handler.hidden = (handler.dataset.handler === "all") !== (mode === "all")
      }
      document.querySelector("#summary").textContent =
        `32 moves  ·  ${calls} handler calls  ·  ${kept} points saved`
    }
    tabs.forEach((btn) => btn.addEventListener("click", () => show(btn.dataset.read)))
    show("last")
  }

  // Code blocks written in Markdown have no button of their own.
  for (const pre of document.querySelectorAll(".prose > pre:not(:first-child)")) {
    const box = document.createElement("div")
    box.className = "snippet"
    const button = document.createElement("button")
    button.dataset.copy = ""
    button.textContent = "Copy"
    pre.replaceWith(box)
    box.append(pre, button)
  }
  for (const button of document.querySelectorAll("[data-copy]")) {
    button.addEventListener("click", async () => {
      const code = button.parentElement.querySelector("code")
      try {
        await navigator.clipboard.writeText(code.textContent)
        button.textContent = "Copied"
      } catch {
        window.getSelection().selectAllChildren(code)
        button.textContent = "Text selected"
      }
      setTimeout(() => (button.textContent = "Copy"), 1900)
    })
  }
  const toc = [...document.querySelectorAll("aside a")]
  if (toc.length) {
    const locate = () => {
      const current =
        toc
          .filter(
            (a) =>
              document.getElementById(a.hash.slice(1)).getBoundingClientRect().top <=
              innerHeight * 0.33,
          )
          .at(-1) ?? toc[0]
      for (const a of toc) {
        if (current === a) a.setAttribute("aria-current", "location")
        else a.removeAttribute("aria-current")
      }
    }
    locate()
    addEventListener("scroll", locate, { passive: true })
  }
}
