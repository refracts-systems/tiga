// Renders scripts/og.html into public/og.png, the social card for every page
// of tiga.rickyraz.com. Headless Chrome draws it with the site's own fonts;
// sharp then quantizes it to a palette PNG, which suits the flat pixel art and
// keeps it small for link previews. The output is committed, so builds need
// neither Chrome nor this script: run `pnpm -C site og` after editing og.html.
import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import sharp from "sharp"

const WIDTH = 1200
const HEIGHT = 630

const CHROME = [
  process.env["CHROME"],
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((path): path is string => Boolean(path && existsSync(path)))
if (!CHROME) throw new Error("Chrome not found: set CHROME to its executable")

const here = import.meta.dirname
const raw = join(mkdtempSync(join(tmpdir(), "tiga-og-")), "og.png")
execFileSync(CHROME, [
  "--headless=new",
  "--disable-gpu",
  "--hide-scrollbars",
  "--force-device-scale-factor=1",
  `--window-size=${WIDTH},${HEIGHT}`,
  // Time for the fonts to load and the script to draw before the shot.
  "--virtual-time-budget=4000",
  "--allow-file-access-from-files",
  `--screenshot=${raw}`,
  pathToFileURL(join(here, "og.html")).href,
])

const out = join(here, "..", "public", "og.png")
const image = sharp(readFileSync(raw))
const { width, height } = await image.metadata()
if (width !== WIDTH || height !== HEIGHT)
  throw new Error(`Chrome drew ${width}×${height}, not ${WIDTH}×${HEIGHT}`)
await image
  .png({ palette: true, colours: 128, quality: 95, effort: 10, compressionLevel: 9 })
  .toFile(out)
process.stdout
  .write(`public/og.png: ${WIDTH}×${HEIGHT}, ${(statSync(out).size / 1024).toFixed(1)} KB
`)
