// Draws the pictures that chat apps and social sites show beside a link, into
// public/cards/: the winter scene, and one for each demo from its still. Run it
// after a build, when a still, a demo's title or the home page has changed.
import { mkdirSync, readFileSync } from "node:fs"
import { setTimeout as sleep } from "node:timers/promises"
import sharp from "sharp"
import { demos } from "../src/demos.mjs"
import { cardOf } from "../src/library.mjs"
import { openChrome } from "./chrome.mjs"
import { serve } from "./serve.mjs"

const size = { width: 1200, height: 630 }
const { base, server } = await serve()
const chrome = await openChrome(size)
mkdirSync("public/cards", { recursive: true })

async function save(card) {
  const png = await chrome.shot({ format: "png", w: size.width, h: size.height })
  // JPEG, since some apps do not show WebP.
  await sharp(png).jpeg({ quality: 86, mozjpeg: true }).toFile(`public${card}`)
}

// The home page itself, without what you can click.
await chrome.go(`${base}/`)
await chrome.js(`document.head.insertAdjacentHTML("beforeend", \`<style>
  header, .scene-bar, .actions, .intro .version, ::-webkit-scrollbar { display: none !important }
  .hero { min-height: 630px !important; padding: 0 !important }
  .winter { --frame: 630px !important }
  .intro { width: 60% !important; margin: 0 !important; padding: 0 !important }
  .intro h1 { font-size: 118px !important; margin: 44px 0 24px !important }
  .intro p { font-size: 29px !important; line-height: 1.4 !important; max-width: 460px !important }
</style>\`)`)
await chrome.js(
  `document.querySelector(".intro").insertAdjacentHTML("afterbegin", '<img src="/brand/lockup-on-dark.svg" width="250" alt="">')`,
)
await chrome.js("dispatchEvent(new Event('resize'))")
await sleep(15_000)
await save(cardOf("/"))

for (const { href, title, example } of demos.filter((demo) => demo.example)) {
  const still = readFileSync(`public/stills/${example}-Full.webp`).toString("base64")
  // oxlint-disable no-await-in-loop -- one window draws them in turn.
  await chrome.js(`document.body.outerHTML = \`<body style="margin:0;background:#062a43">
    <img src="data:image/webp;base64,${still}" width="1200" height="500" style="display:block">
    <div style="height:130px;padding:0 56px;display:flex;align-items:center;justify-content:space-between;color:#f4f9fc;font:640 46px Geist;letter-spacing:-.035em">
      <span>${title}</span><img src="/brand/lockup-on-dark.svg" width="270" alt="">
    </div></body>\``)
  await chrome.js(
    "Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]).then(() => true)",
  )
  await save(cardOf(href))
  // oxlint-enable no-await-in-loop
}
chrome.close()
server.close()
