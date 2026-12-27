import { readFileSync } from "node:fs"
import { brand, pages, tabName } from "../library.mjs"

const written = import.meta.glob("../content/**/*.{md,mdx}", { eager: true })

const words = (text) =>
  text
    .replaceAll(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replaceAll(/[`*|\\]/g, "")
    .replaceAll(/\s+/g, " ")
    .trim()

/** One entry for each page, section, error code, and row of a "When it goes wrong" table. */
function entriesOf(page) {
  const at = `../content${page.href.slice(0, -1)}.md`
  const file = [at + "x", at].find((path) => written[path])
  const place = page.group ? `${tabName(page.tab)} · ${page.group}` : tabName(page.tab)
  const doc = file && written[file]
  const summary = page.summary ?? doc?.summary ?? doc?.frontmatter?.summary ?? ""
  const own = { kind: "page", title: page.title, place, href: page.href }
  if (!doc) return [{ ...own, text: `${page.keywords} ${summary}` }]

  const source = readFileSync(`src/${file.slice(3)}`, "utf8").replaceAll("\r\n", "\n")
  // The names in backticks: props, functions and error codes.
  const names = [...source.matchAll(/`([^`\n]{2,60})`/g)].map(([, name]) => name)
  const entries = [{ ...own, text: `${page.keywords} ${summary} ${[...new Set(names)].join(" ")}` }]
  const parts = source.split(/^## /m).slice(1)
  for (const [i, { slug, text }] of doc
    .getHeadings()
    .filter((heading) => heading.depth === 2)
    .entries()) {
    const href = `${page.href}#${slug}`
    const lines = parts[i]?.split("\n") ?? []
    if (/^TIGA_E\d+$/.test(text)) {
      const about = words(parts[i].slice(text.length).trim().split("\n\n")[0])
      entries.push({ kind: "error", title: text, place: about.slice(0, 110), href, text: about })
    } else if (text === "When it goes wrong") {
      for (const row of lines.filter((line) => line.startsWith("|")).slice(2)) {
        const [, seen, why] = row.split(/(?<!\\)\|/).map(words)
        // The error page has these already.
        if (/^TIGA_E\d+$/.test(seen)) continue
        entries.push({ kind: "symptom", title: seen, place: page.title, href, text: why })
      }
    } else if (!/^(See it run|How it works|What it uses)$/.test(text)) {
      entries.push({ kind: "section", title: text, place: page.title, href, text: "" })
    }
  }
  return entries
}

const about = {
  kind: "page",
  title: brand.title,
  place: "solid-tiga",
  href: brand.href,
  text: `${brand.keywords} ${brand.summary}`,
}

export function GET() {
  return new Response(JSON.stringify([...pages.flatMap(entriesOf), about]), {
    headers: { "content-type": "application/json" },
  })
}
