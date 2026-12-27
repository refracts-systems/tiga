// oxlint-disable no-await-in-loop, no-console -- one page at a time per browser, and a report.
// Runs the code editor at /play/ in a real browser, for every example in dist/:
// each version has to draw, a change has to run, a typing error has to name its
// line, and correcting it has to draw again. One example also gets mistakes that
// show only when the code runs.
//
//   node scripts/sweep-play.mjs [--webgl] [--phone] [--shots=<folder>] [words]
import { readdirSync, writeFileSync } from "node:fs"
import { setTimeout as sleep } from "node:timers/promises"
import { openChrome, until } from "./chrome.mjs"
import { serve } from "./serve.mjs"

const args = process.argv.slice(2)
const webgl = args.includes("--webgl")
const phone = args.includes("--phone")
const outAt = args.find((arg) => arg.startsWith("--shots="))?.slice(8)
const words = args.filter((arg) => !arg.startsWith("--"))
const { base, server } = await serve()
const failures = []
const queue = readdirSync("src/examples").filter(
  (name) => words.length === 0 || words.some((word) => name.includes(word)),
)
// The last one is the editor's own, about a window that draws slowly.
const known =
  /powerPreference|Automatic fallback to software WebGL|GPU stall due to ReadPixels|models\/missing\.glb|Measure loop restarted/

const drawing =
  "document.querySelector('.play iframe')?.contentDocument?.querySelector('.drawn canvas')"

const app = (body, tag = "<Box />") => `import { createSignal } from "solid-js"
import { useFrame } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
function Box() { ${body} }
export default () => <Canvas fallback="webgl2">${tag}</Canvas>`
const box = "<mesh><boxGeometry /><meshBasicMaterial color='red' /></mesh>"
const mistakes = [
  [app("return <mesh position={[nope.x, 0, 0]} />"), "nope is not defined"],
  [app(`useFrame(() => { throw new Error("in a frame") }); return ${box}`), "in a frame"],
  [app(`const [a, setA] = createSignal(0); setA(1); return ${box}`), "REACTIVE_WRITE_IN_OWNED"],
  [app("", "<nothing />"), "TIGA_E001"],
  [`import x from "lodash"\n${app("")}`, '"lodash" is not available'],
]

async function visit(chrome, example) {
  const { js, problems, send } = chrome
  problems.length = 0
  const status = () => js("document.querySelector('.play [data-out=status]').textContent")
  const problem = () =>
    js("{const p=document.querySelector('.play .problem'); p.hidden ? '' : p.innerText}")
  const press = async (key, code, modifiers = 0, text) => {
    for (const type of [text ? "keyDown" : "rawKeyDown", "keyUp"]) {
      await send("Input.dispatchKeyEvent", {
        type,
        key,
        code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
        windowsVirtualKeyCode: code,
        modifiers,
        text: type === "keyUp" ? undefined : text,
      })
    }
  }
  /** Types a line at the end of the file. */
  async function add(text) {
    await js("document.querySelector('.play .cm-content').focus()")
    await press("End", 35, 2)
    // The editor draws only the lines on screen, and needs a frame to move there.
    await sleep(200)
    await press("Enter", 13, 0, "\r")
    await send("Input.insertText", { text })
  }
  const settled = async (what) => {
    await until(
      what,
      async () => {
        const said = await problem()
        if (said) throw new Error(`says: ${said}`)
        return (await js(`!!${drawing}`)) && /^(Drawing|Resting)/.test(await status())
      },
      40_000,
    )
  }
  await chrome.go(`${base}/play/${example}/`)
  const wide = await js("document.documentElement.scrollWidth - innerWidth")
  if (wide > 0) throw new Error(`is ${wide} px wider than the window`)
  // A status that changes the size of the canvas makes it draw without end.
  const sizes = await js(`{
    const said = document.querySelector(".play [data-out=status]"), kept = said.textContent
    const view = document.querySelector(".play .view")
    const both = ["Drawing", "Resting: nothing changes, so nothing is drawn"].map((text) => {
      said.textContent = text
      return view.offsetWidth + "x" + view.offsetHeight
    })
    said.textContent = kept
    both
  }`)
  if (sizes[0] !== sizes[1]) throw new Error(`the status resizes the canvas: ${sizes}`)
  const levels = await js(
    "[...document.querySelectorAll('[data-level-button]')].map((b) => b.dataset.levelButton)",
  )
  const needs = await js(
    "JSON.parse(document.querySelector('.play script').textContent).levels.filter((l) => l.needsGpu).map((l) => l.id)",
  )
  for (const id of levels.length > 0 ? levels : [undefined]) {
    if (id !== undefined) {
      // Another version: the picture of the last one must be gone first.
      await js("document.querySelector('.play iframe')?.remove()")
      await js(`document.querySelector('[data-level-button="${id}"]').click()`)
    }
    if (webgl && needs.includes(id)) {
      await until("the explanation", async () => /needs WebGPU/.test(await problem()))
      continue
    }
    await settled(`${id ?? "it"} to draw`)
  }
  if (outAt) {
    const name = `${outAt}/play-${example}${webgl ? "-gl" : ""}${phone ? "-phone" : ""}.png`
    writeFileSync(name, await chrome.shot({ format: "png" }))
  }
  if (webgl && needs.length > 0) return
  // A change that runs: the module sees it.
  await add("globalThis.edited = true")
  await until("the change to run", () =>
    js("!!document.querySelector('.play iframe')?.contentWindow.edited"),
  )
  await settled("the changed code to draw")
  const text = () =>
    js(
      `{const key = Object.keys(sessionStorage).find((k) => k.startsWith("tiga-play:${example}:"));
        Object.values(JSON.parse(sessionStorage.getItem(key)))[0]}`,
    )
  const line = (await text()).split("\n").length
  await add("const = 1")
  await until("the error", problem)
  const said = await problem()
  if (!said.includes(`line ${line + 1}:`))
    throw new Error(
      `line ${line + 1} is wrong, not "${said}", after\n${(await text()).split("\n").slice(-5).join("\n")}`,
    )
  if (outAt) {
    await chrome.js("document.querySelector('.problem button').click()")
    writeFileSync(`${outAt}/play-${example}-error.png`, await chrome.shot({ format: "png" }))
  }
  await js("document.querySelector('.play [data-reset]').click()")
  await until("the error to go", async () => (await problem()) === "")
  await settled("the first code to draw again")
  if (example === "t") {
    const paste = async (code) => {
      await js("document.querySelector('.play .cm-content').focus()")
      await press("a", 65, 2)
      await js(`{const data = new DataTransfer(); data.setData("text/plain", ${JSON.stringify(code)});
        document.querySelector(".play .cm-content").dispatchEvent(new ClipboardEvent("paste",
          { clipboardData: data, bubbles: true, cancelable: true }))}`)
    }
    for (const [code, message] of mistakes) {
      await paste(code)
      await until(message, async () => (await problem()).includes(message))
      await paste(app(`return ${box}`))
      await until("the error to go", async () => (await problem()) === "")
      await settled("the corrected code to draw")
    }
    // The last code may hold an endless loop, so a new visit waits for Run.
    await chrome.go(`${base}/`)
    await chrome.go(`${base}/play/${example}/`)
    await until("the editor to wait", async () => /Press Run/.test(await status()))
    await js("document.querySelector('.play [data-run]').click()")
    await settled("the kept code to draw")
    // Solid explains its own errors in the console.
    problems.length = 0
  }
  for (const told of problems) if (!known.test(told)) failures.push(`${example} ${told}`)
}

async function worker() {
  const chrome = await openChrome({ width: phone ? 390 : 1400, webgl })
  try {
    for (let example = queue.shift(); example; example = queue.shift()) {
      const start = Date.now()
      await visit(chrome, example).catch((error) => failures.push(`${example} ${error.message}`))
      console.log(example, `${((Date.now() - start) / 1000).toFixed(1)} s`)
    }
  } finally {
    chrome.close()
  }
}
await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker))
server.close()
console.log(
  failures.length === 0 ? "\nAll fine." : `\n${failures.length} problems:\n${failures.join("\n")}`,
)
process.exit(failures.length === 0 ? 0 : 1)
