// A headless Chrome that draws on the CPU (SwiftShader), driven over the DevTools
// protocol. Set CHROME to its path when it is not in the usual place.
import { spawn } from "node:child_process"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"

const places = {
  win32: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  darwin: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
}
const flags = [
  "--headless=new",
  "--enable-unsafe-webgpu",
  "--use-webgpu-adapter=swiftshader",
  "--enable-features=Vulkan",
  "--use-vulkan=swiftshader",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--no-first-run",
  "--remote-debugging-port=0",
]

export async function until(what, check, ms = 30_000) {
  const end = Date.now() + ms
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- waits for one thing.
    const got = await check()
    if (got) return got
    if (Date.now() > end) throw new Error(`waited ${ms / 1000} s for ${what}`)
    // oxlint-disable-next-line no-await-in-loop -- waits for one thing.
    await sleep(80)
  }
}

export async function openChrome({ width = 1200, height = 900, webgl = false } = {}) {
  const chrome = spawn(process.env.CHROME ?? places[process.platform] ?? "google-chrome", [
    ...flags,
    `--window-size=${width},${height}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), "tiga-site-"))}`,
    "about:blank",
  ])
  let output = ""
  chrome.stderr.on("data", (data) => (output += data))
  const address = await until("Chrome", () => /DevTools listening on (ws:\S+)/.exec(output)?.[1])
  const list = await (await fetch(`http://127.0.0.1:${new URL(address).port}/json/list`)).json()
  const socket = new WebSocket(list.find((tab) => tab.type === "page").webSocketDebuggerUrl)
  await new Promise((resolve) => {
    socket.addEventListener("open", resolve, { once: true })
  })

  /** Console errors and warnings, and exceptions. */
  const problems = []
  const waiting = new Map()
  let next = 1
  socket.addEventListener("message", ({ data }) => {
    const { id, method, params, result, error } = JSON.parse(data)
    if (id) {
      waiting.get(id)?.(error ? { error } : result)
      waiting.delete(id)
    } else if (method === "Runtime.exceptionThrown") {
      const { exception, text } = params.exceptionDetails
      problems.push((exception?.description ?? text).slice(0, 600))
    } else if (
      method === "Runtime.consoleAPICalled" &&
      ["error", "warning", "assert"].includes(params.type)
    ) {
      const text = params.args.map((arg) => arg.value ?? arg.description).join(" ")
      problems.push(`${params.type}: ${text.slice(0, 600)}`)
    }
  })
  function send(method, params = {}) {
    return new Promise((resolve) => {
      const id = next++
      waiting.set(id, resolve)
      socket.send(JSON.stringify({ id, method, params }))
    })
  }
  async function js(expression) {
    const { result, exceptionDetails } = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? "eval failed")
    return result?.value
  }
  await Promise.all(["Runtime", "Page"].map((domain) => send(`${domain}.enable`)))
  await send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width < 600,
  })
  // The site's driver check sends this adapter to WebGL 2 (src/surface.mjs).
  if (webgl) {
    await send("Page.addScriptToEvaluateOnNewDocument", {
      source: `navigator.gpu.requestAdapter = async () => ({ info: { vendor: "amd", architecture: "gcn-5" } })`,
    })
  }
  async function go(url) {
    await send("Page.navigate", { url })
    await until(url, () =>
      js(`location.href === ${JSON.stringify(url)} && document.readyState === "complete"`),
    )
    const adapter =
      !webgl &&
      (await js(
        "navigator.gpu?.requestAdapter().then((a) => a?.info.vendor + a?.info.architecture)",
      ))
    if (!webgl && !/swiftshader|google/i.test(adapter)) {
      throw new Error(`Chrome picked a real GPU: ${adapter}`)
    }
  }
  /** Saves part of the window: "png", "webp". */
  async function shot({ x = 0, y = 0, w = width, h = height, format = "webp" } = {}) {
    const top = await js("scrollY")
    const { data } = await send("Page.captureScreenshot", {
      format,
      quality: format === "png" ? undefined : 82,
      clip: { x, y: y + top, width: w, height: h, scale: 1 },
    })
    return Buffer.from(data, "base64")
  }
  function mouse(type, x, y) {
    const held = type === "mousePressed"
    return send("Input.dispatchMouseEvent", {
      type,
      x,
      y,
      button: type === "mouseMoved" ? "none" : "left",
      buttons: held ? 1 : 0,
      clickCount: 1,
    })
  }
  function close() {
    socket.close()
    chrome.kill()
  }
  return { send, js, go, shot, mouse, problems, close }
}
