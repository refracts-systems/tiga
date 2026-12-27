import { existsSync, readFileSync } from "node:fs"
import { columns, install, markdownOf, moved, pages, release, site, tabs } from "./library.mjs"
import { demos } from "./demos.mjs"
import { excerpt, added, filesOf, read } from "./stage/code.mjs"

// Every page as Markdown, for coding agents. The text is the page's own file in
// src/content. What the page draws with a component is written out: the scene
// becomes its code.

const written = import.meta.glob("./content/**/*.{md,mdx}", { eager: true })
const raw = "https://raw.githubusercontent.com/refracts-systems/tiga/main/site/"

const fence = (code, lang) => `\`\`\`${lang}\n${code.trimEnd()}\n\`\`\``
const pageAt = (href) => pages.find((page) => page.href === href)

/** The text and the exports of a page's file. */
function docOf({ href }) {
  const at = `./content${href.slice(0, -1)}.md`
  const file = [at + "x", at].find((path) => written[path])
  if (!file) return {}
  const source = readFileSync(`src/${file.slice(2)}`, "utf8").replaceAll("\r\n", "\n")
  return { ...written[file].frontmatter, ...written[file], source: undefined, text: source }
}

const summaryOf = (page) => page.summary ?? docOf(page).summary

/** A link to a page of the site becomes a link to its Markdown. */
function absolute(target) {
  const [path, anchor] = target.split("#")
  const to = moved[path] ?? path
  if (to.startsWith("http")) return to
  return site + (pageAt(to) ? markdownOf(to) : to) + (anchor ? `#${anchor}` : "")
}

const list = (links) =>
  links.map((page) => `- [${page.title}](${absolute(page.href)}): ${summaryOf(page)}`).join("\n")

function stage(tag, short) {
  const example = /example="([^"]+)"/.exec(tag)[1]
  const needs = /needs="([^"]+)"/.exec(tag)?.[1] ?? ""
  const files = new Set(
    (short && hasStart(tag) ? ["Start"] : ["Start", "Full"]).flatMap((id) =>
      levelFiles(example, id),
    ),
  )
  const own = [...files].filter((path) => path.startsWith("examples/"))
  const scenery = [...files].filter((path) => !path.startsWith("examples/"))
  const notes = own.map((path) => {
    const name = path.split("/").at(-1)
    const gpu = needs.split(" ").includes(name.slice(0, -4)) ? " It needs WebGPU." : ""
    const about = { "Start.jsx": "the short version", "Full.jsx": "the full scene" }[name]
    return `\`${name}\`${about ? `, ${about}` : ", which shows the scene"}:${gpu}\n\n${fence(read(path), "jsx")}`
  })
  if (scenery.length) {
    notes.push(
      `The scenery it imports: ${scenery.map((path) => `[${path}](${raw}src/${path})`).join(", ")}.`,
    )
  }
  return notes.join("\n\n")
}

const hasStart = (tag) => existsSync(`src/examples/${/example="([^"]+)"/.exec(tag)[1]}/Start.jsx`)

function levelFiles(example, id) {
  try {
    return filesOf(example, id)
  } catch (error) {
    if (error.code === "ENOENT") return []
    throw error
  }
}

function step(n, last) {
  const code = read(`examples/first-scene/${n}.jsx`)
  if (n === 1 || n === last) return `The whole file:\n\n${fence(code, "jsx")}`
  const shown = excerpt(code, added(read(`examples/first-scene/${n - 1}.jsx`), code))
  const lines = []
  code.split("\n").forEach((line, i) => {
    if (shown.has(i + 1)) lines.push(line)
    else if (lines.at(-1) !== "// …") lines.push("// …")
  })
  return `What changes in the file:\n\n${fence(lines.join("\n"), "jsx")}`
}

/** Each component of the MDX files, as text. Only the parts outside code blocks come here. */
function writeOut(text, doc, short) {
  return text
    .replaceAll(/^<Stage\b[\s\S]*?\/>$/gm, (tag) => stage(tag, short))
    .replaceAll(/^<picture>[\s\S]*?^<\/picture>$/gm, "")
    .replaceAll(/^<Files\b[\s\S]*?\/>$/gm, (tag) =>
      [...tag.matchAll(/"([^"]+)"/g)].map(([, path]) => `- [${path}](${raw}${path})`).join("\n"),
    )
    .replaceAll(/^<Uses id="([^"]+)" \/>$/gm, (_, id) =>
      list(demos.find((demo) => demo.id === id).uses.map(pageAt)),
    )
    .replaceAll(/^<Steps\b.*>\n/gm, "")
    .replaceAll(/^<Step n=\{(\d+)\}.*>$/gm, (_, n) => {
      const { steps } = doc
      return `## ${n}. ${steps[n - 1]}\n\n${step(+n, steps.length)}`
    })
    .replaceAll(/^(?:<Three>|<Fragment slot="three">)$/gm, "In plain three.js:")
    .replaceAll(
      /^<details class="three">\n\s*<summary>In plain three\.js.*\n\s*<div class="aside-body">$/gm,
      "In plain three.js:",
    )
    .replaceAll(/^\s*<\/div>\n<\/details>$/gm, "")
    .replaceAll(/^(?:<Fragment slot="try">|<\/(?:Fragment|Step|Steps|Three)>)$/gm, "")
    .replaceAll(/^<div class="snippet">[\s\S]*?^<\/div>$/gm, () =>
      fence(`npm init -y\n${install}`, "sh"),
    )
    .replaceAll(
      /^<Stroke \/>$/gm,
      "0.2 calls the handler 32 times. 0.3 calls it 4 times, and `event.coalesced` still has all 32 points.",
    )
    .replaceAll(/^<TagBox \/>\n/gm, "")
    .replaceAll(/^<div class="poster">[\s\S]*?^<\/div>$/gm, `The scene is on ${site}/.`)
    .replaceAll(/^<!--.*-->$/gm, "")
    .replaceAll(/\]\((\/[^)\s]*)\)/g, (_, target) => `](${absolute(target)})`)
}

function bodyOf(page, short) {
  const doc = docOf(page)
  if (!doc.text) {
    return columns(page.tab)
      .map(([group, links]) => `## ${group}\n\n${list(links)}`)
      .join("\n\n")
  }
  const text = doc.text
    .replace(/^---\n[\s\S]*?\n---\n/, "")
    // The imports and exports of an MDX file come before its text.
    .replace(/^(?:import .*\n|export const \w+ =(?: .*\n|\n .*\n)(?:(?: .*|\])\n)*|\n)+/, "")
  return text
    .split(/(^ *```[\s\S]*?^ *```$)/m)
    .map((part, i) => (i % 2 ? part : writeOut(part, doc, short)))
    .join("")
    .replaceAll(/\n{3,}/g, "\n\n")
    .trim()
}

/** A page as Markdown. `short`: without the full scenes. */
export function markdown(page, { short = false } = {}) {
  const { signature } = docOf(page)
  const pack = tabs.find(({ id }) => id === page.tab)?.name
  return `---
title: ${JSON.stringify(page.title)}
description: ${JSON.stringify(summaryOf(page))}
url: ${site}${page.href}
version: ${release}
---

# ${page.title}${signature ? ` \`${signature}\`` : ""}

${summaryOf(page)}
${pack ? `\nPackage: \`${pack}\`\n` : ""}
${bodyOf(page, short)}

---

All pages: ${site}/llms.txt
`
}

/** The guides and the reference in one file. The demos and the full scenes stay out: they are long, and mostly scenery. */
export const everything = () =>
  pages
    .filter(({ tab }) => tab !== "demos")
    .map((page) => markdown(page, { short: true }))
    .join("\n")

/** The repository's llms.txt, with every page of this site. */
export function index() {
  const kb = Math.round(Buffer.byteLength(everything()) / 1024)
  const chapters = [
    ["learn", "Guides"],
    ...tabs.map(({ id, name }) => [id, name]),
    ["demos", "Demos"],
  ]
  const contents = chapters.map(
    ([tab, name]) => `### ${name}\n\n${list(pages.filter((page) => page.tab === tab))}`,
  )
  const text = readFileSync("../llms.txt", "utf8")
    .replaceAll("\r\n", "\n")
    .replace(/^Docs site: .*$/m, `Docs site: ${site}/`)
  return text.replace(
    "\n## Docs\n",
    () => `
## Pages

Each page of the site as Markdown, for ${release}. For any page, add \`index.md\` to its address.
All guides and references in one file, ${kb} KB, without the demos and the full scenes: ${site}/llms-full.txt

${contents.join("\n\n")}

## Docs
`,
  )
}
