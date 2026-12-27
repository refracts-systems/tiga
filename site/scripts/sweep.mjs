// oxlint-disable no-await-in-loop, no-console -- one page at a time per browser, and a report.
// Runs every example on every page of dist/ in a real browser: it has to draw,
// each of its controls has to work, and the console has to stay empty.
//
//   node scripts/sweep.mjs            check all pages on WebGPU
//   node scripts/sweep.mjs --webgl    the same on WebGL 2
//   node scripts/sweep.mjs --stills   also save public/stills/*.webp
//   node scripts/sweep.mjs --phone    a 390 pixel wide window
//   node scripts/sweep.mjs signals    only addresses with this in them
import { mkdirSync, writeFileSync } from "node:fs"
import { setTimeout as sleep } from "node:timers/promises"
import { pages } from "../src/library.mjs"
import { openChrome, until } from "./chrome.mjs"
import { serve } from "./serve.mjs"

const args = process.argv.slice(2)
const has = (flag) => args.includes(flag)
const words = args.filter((arg) => !arg.startsWith("--"))
const webgl = has("--webgl")
const phone = has("--phone")
const outAt = args.find((arg) => arg.startsWith("--shots="))?.slice(8)

const { base, server } = await serve()

// The still is the whole view, without its controls.
const still = { w: 1200, h: 500 }
const stillCss = `::-webkit-scrollbar,.panel,header{display:none!important}
.view{position:fixed!important;inset:0 auto auto 0!important;width:${still.w}px!important;
height:${still.h}px!important;max-height:none!important;z-index:99}`

// Expected: three asks for a power preference Chrome ignores, and one example
// loads a file that is not there.
const known =
  /powerPreference|Automatic fallback to software WebGL|GPU stall due to ReadPixels|models\/missing\.glb/
const failures = []
const queue = pages
  .map((page) => page.href)
  .filter((href) => words.length === 0 || words.some((word) => href.includes(word)))

async function level(chrome, href, id) {
  const { js } = chrome
  const name = await js(`document.querySelector(".stage").dataset.stage`)
  const status = () => js(`document.querySelector('[data-out="status"]').textContent`)
  const canvas = `document.querySelector(".stage .view")`
  // On WebGL 2 these keep their picture, and say why.
  const needs = await js(`document.querySelector(".stage").dataset.needsGpu ?? ""`)
  if (webgl && needs.includes(id)) {
    await until(`${name}/${id} to explain itself`, async () => /needs WebGPU/.test(await status()))
    if (await js(`${canvas}.classList.contains("drawn")`)) throw new Error("still draws")
    return "Resting"
  }
  await until(`${name}/${id} to draw`, () => js(`${canvas}.classList.contains("drawn")`), 25_000)
  await sleep(Number(await js(`document.querySelector(".stage").dataset.settle ?? 700`)))
  if (has("--stills")) {
    await js(`{const s=document.createElement("style");s.id="still";
      s.textContent=${JSON.stringify(stillCss)};document.head.append(s)}`)
    await sleep(500)
    mkdirSync("public/stills", { recursive: true })
    writeFileSync(`public/stills/${name}-${id}.webp`, await chrome.shot(still))
    await js(`document.querySelector("#still").remove()`)
  }
  if (outAt) {
    await js(`document.querySelector(".stage").scrollIntoView({behavior:"instant",block:"center"})`)
    await sleep(300)
    const file = `${outAt}/${name}-${id}${webgl ? "-gl" : ""}${phone ? "-phone" : ""}.png`
    writeFileSync(file, await chrome.shot({ format: "png" }))
  }
  // Every control once; the last value of a slider, then its first.
  const count = await js(`${canvas}.querySelectorAll(".panel button,.panel input").length`)
  for (let i = 0; i < count; i++) {
    await js(`{const c=${canvas}.querySelectorAll(".panel button,.panel input")[${i}];
      if (c?.type === "range") for (const v of [c.max, c.min]) {
        c.value = v; c.dispatchEvent(new Event("input", { bubbles: true }))
      } else c?.click()}`)
    await sleep(120)
  }
  await sleep(200)
  return status()
}

async function visit(chrome, href) {
  const { js, problems } = chrome
  problems.length = 0
  const say = (text) => failures.push(`${href} ${text}`)
  await chrome.go(base + href)
  const wide = await js("document.documentElement.scrollWidth - innerWidth")
  if (wide > 0) say(`is ${wide} px wider than the window`)
  const report = []
  if (await js(`!!document.querySelector(".stage")`)) {
    await js(
      `document.querySelector(".stage .view").scrollIntoView({behavior:"instant",block:"center"})`,
    )
    const ids = await js(
      `[...document.querySelectorAll("[data-level-button]")].map((b) => b.dataset.levelButton)`,
    )
    if (ids.length === 0) ids.push(await js(`document.querySelector(".stage").dataset.level`))
    for (const [i, id] of ids.entries()) {
      try {
        if (i > 0) await js(`document.querySelector('[data-level-button="${id}"]').click()`)
        await sleep(150)
        const status = await level(chrome, href, id)
        if (!/^(Drawing|Resting)/.test(status)) say(`${id}: ${status}`)
        report.push(id)
      } catch (error) {
        const status = await js(`document.querySelector('[data-out="status"]').textContent`)
        say(`${id}: ${error.message}. It says: ${status}`)
      }
    }
  }
  for (const problem of problems.filter((text) => !known.test(text))) say(problem)
  console.log(href, report.join(" "))
}

async function worker() {
  const chrome = await openChrome({ width: phone ? 390 : still.w, webgl })
  try {
    for (let href = queue.shift(); href; href = queue.shift()) {
      await visit(chrome, href).catch((error) => failures.push(`${href} ${error.message}`))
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
