// Builds the docs pages from the repo's own Markdown, so docs/*.md, the package
// READMEs and the changelog stay the one source. Each page becomes
// site/docs/<slug>/index.html (generated, git-ignored), which Vite then builds
// like any other page, with the fonts and CSS linked from src/.
import { cpSync, mkdirSync, readFileSync, rmSync, watch, writeFileSync } from "node:fs"
import { dirname, join, posix, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import GithubSlugger from "github-slugger"
import { Marked, type Tokens } from "marked"
import { createHighlighter, type Highlighter } from "shiki"
import type { Plugin } from "vite"

const here = dirname(fileURLToPath(import.meta.url))
export const SITE: string = resolve(here, "..")
export const REPO: string = resolve(SITE, "..")
const OUT = join(SITE, "docs")
const GITHUB = "https://github.com/refracts-systems/tiga/blob/main/"
/** The site's origin, for canonical links and social cards. */
const ORIGIN = "https://tiga.rickyraz.com"

export interface DocPage {
  slug: string
  title: string
  /** Repo-relative Markdown source. */
  source: string
  group: "Start" | "Packages" | "Guides" | "Project"
}

/** The pages, in sidebar order. */
export const PAGES: DocPage[] = [
  { slug: "getting-started", title: "Getting started", source: "README.md", group: "Start" },
  { slug: "r3f-port", title: "Coming from R3F", source: "docs/r3f-port.md", group: "Start" },
  { slug: "solid-tiga", title: "solid-tiga", source: "packages/tiga/README.md", group: "Packages" },
  { slug: "web", title: "@solid-tiga/web", source: "packages/web/README.md", group: "Packages" },
  { slug: "vite", title: "@solid-tiga/vite", source: "packages/vite/README.md", group: "Packages" },
  { slug: "test", title: "@solid-tiga/test", source: "packages/test/README.md", group: "Packages" },
  { slug: "architecture", title: "Architecture", source: "docs/architecture.md", group: "Guides" },
  { slug: "errors", title: "Errors", source: "docs/errors.md", group: "Guides" },
  {
    slug: "troubleshooting",
    title: "Troubleshooting",
    source: "docs/troubleshooting.md",
    group: "Guides",
  },
  {
    slug: "benchmarks",
    title: "Benchmarks",
    source: "benchmarks/results/SUMMARY.md",
    group: "Project",
  },
  { slug: "roadmap", title: "Roadmap", source: "docs/roadmap.md", group: "Project" },
  { slug: "releasing", title: "Releasing", source: "docs/releasing.md", group: "Project" },
  { slug: "changelog", title: "Changelog", source: "CHANGELOG.md", group: "Project" },
]

const bySource = new Map(PAGES.map((page) => [page.source, page]))

const escape = (text: string): string =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")

/**
 * A link in a Markdown file, as the site serves it: another page → /docs/<slug>,
 * llms.txt → /llms.txt, any other repo file → GitHub, URLs unchanged.
 */
export function rewriteLink(href: string, source: string): string {
  if (/^[a-z]+:/i.test(href) || href.startsWith("#") || href.startsWith("/")) return href
  const [path = "", hash] = href.split("#")
  const target = posix.normalize(posix.join(posix.dirname(source), path))
  const page = bySource.get(target)
  const anchor = hash ? `#${hash}` : ""
  if (page) return `/docs/${page.slug}/${anchor}`
  if (target === "llms.txt") return "/llms.txt"
  if (target.startsWith("docs/assets/")) return `/${target}`
  return `${GITHUB}${target}${anchor}`
}

let highlighter: Promise<Highlighter> | undefined
const getHighlighter = (): Promise<Highlighter> =>
  (highlighter ??= createHighlighter({
    themes: ["github-dark"],
    langs: ["ts", "tsx", "js", "jsx", "sh", "json", "yaml", "diff", "html", "css", "wgsl"],
  }))

/** A Markdown file as HTML, with heading ids GitHub would give them. */
export async function renderMarkdown(
  markdown: string,
  source: string,
): Promise<{ html: string; headings: Array<{ depth: number; text: string; id: string }> }> {
  const shiki = await getHighlighter()
  const slugger = new GithubSlugger()
  const headings: Array<{ depth: number; text: string; id: string }> = []
  const marked = new Marked({
    gfm: true,
    renderer: {
      heading({ tokens, depth, text }: Tokens.Heading) {
        const id = slugger.slug(text)
        headings.push({ depth, text, id })
        return `<h${depth} id="${id}"><a class="anchor" href="#${id}">${this.parser.parseInline(tokens)}</a></h${depth}>\n`
      },
      link({ href, title, tokens }: Tokens.Link) {
        const to = rewriteLink(href, source)
        const external = /^https?:/.test(to) ? ' rel="noopener"' : ""
        const titled = title ? ` title="${escape(title)}"` : ""
        return `<a href="${escape(to)}"${titled}${external}>${this.parser.parseInline(tokens)}</a>`
      },
      image({ href, title, text }: Tokens.Image) {
        const titled = title ? ` title="${escape(title)}"` : ""
        return `<img src="${escape(rewriteLink(href, source))}" alt="${escape(text)}"${titled} loading="lazy" />`
      },
      code({ text, lang }: Tokens.Code) {
        const language = shiki.getLoadedLanguages().includes(lang ?? "") ? lang! : "text"
        return shiki.codeToHtml(text, { lang: language, theme: "github-dark" })
      },
    },
  })
  // Raw HTML in the READMEs points at repo paths too (<img src="docs/assets/…">).
  const fixed = markdown.replaceAll(
    /(<img[^>]*\ssrc=")([^"]+)"/g,
    (_, start: string, src: string) => `${start}${rewriteLink(src, source)}"`,
  )
  const html = await marked.parse(fixed)
  return { html, headings }
}

function sidebar(current: string): string {
  const groups = new Map<string, DocPage[]>()
  for (const page of PAGES) groups.set(page.group, [...(groups.get(page.group) ?? []), page])
  return [...groups]
    .map(
      ([group, pages]) =>
        `<p class="group">${group}</p><ul>${pages
          .map(
            (p) =>
              `<li><a href="/docs/${p.slug}/"${p.slug === current ? ' aria-current="page"' : ""}>${escape(p.title)}</a></li>`,
          )
          .join("")}</ul>`,
    )
    .join("")
}

/** One page's HTML document. */
export function pageDocument(
  page: DocPage,
  body: string,
  headings: Array<{ depth: number; text: string; id: string }>,
): string {
  const toc = headings
    .filter((h) => h.depth === 2 || h.depth === 3)
    .map((h) => `<li class="d${h.depth}"><a href="#${h.id}">${escape(h.text)}</a></li>`)
    .join("")
  const edit = `${GITHUB}${page.source}`
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escape(page.title)} · Tiga docs</title>
    <meta name="description" content="Tiga, a three.js renderer for Solid 2, WebGPU first: ${escape(page.title)}." />
    <link rel="canonical" href="${ORIGIN}/docs/${page.slug}/" />
    <meta name="theme-color" content="#0e1014" />
    <meta property="og:type" content="article" />
    <meta property="og:site_name" content="Tiga" />
    <meta property="og:url" content="${ORIGIN}/docs/${page.slug}/" />
    <meta property="og:title" content="${escape(page.title)} · Tiga docs" />
    <meta property="og:description" content="Tiga, a three.js renderer for Solid 2, WebGPU first: ${escape(page.title)}." />
    <meta property="og:image" content="https://tiga.rickyraz.com/og.png" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="Tiga: three.js for Solid 2, WebGPU first. A voxel island beside the npm install line." />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escape(page.title)} · Tiga docs" />
    <meta name="twitter:description" content="Tiga, a three.js renderer for Solid 2, WebGPU first: ${escape(page.title)}." />
    <meta name="twitter:image" content="https://tiga.rickyraz.com/og.png" />
    <meta name="twitter:image:alt" content="Tiga: three.js for Solid 2, WebGPU first. A voxel island beside the npm install line." />
    <link rel="icon" href="/favicon.svg" />
    <link rel="stylesheet" href="/src/fonts.css" />
    <link rel="stylesheet" href="/src/theme.css" />
    <link rel="stylesheet" href="/src/docs/docs.css" />
  </head>
  <body class="docs">
    <header class="bar">
      <a class="brand" href="/">TIGA</a>
      <nav><a href="/#world">World</a><a href="/docs/getting-started/">Docs</a><a href="/demos/">Demos</a><a href="https://github.com/refracts-systems/tiga" rel="noopener">GitHub</a></nav>
    </header>
    <div class="layout">
      <aside class="sidebar">${sidebar(page.slug)}</aside>
      <main class="prose">${body}<p class="edit"><a href="${edit}" rel="noopener">Edit this page on GitHub</a></p></main>
      <aside class="toc">${toc ? `<p class="group">On this page</p><ul>${toc}</ul>` : ""}</aside>
    </div>
  </body>
</html>
`
}

/** Writes every page and copies the assets the pages use. Returns the generated HTML paths. */
export async function buildDocs(): Promise<string[]> {
  rmSync(OUT, { recursive: true, force: true })
  const files: string[] = []
  for (const page of PAGES) {
    const markdown = readFileSync(join(REPO, page.source), "utf8")
    const { html, headings } = await renderMarkdown(markdown, page.source)
    const file = join(OUT, page.slug, "index.html")
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, pageDocument(page, html, headings))
    files.push(file)
  }
  const index = join(OUT, "index.html")
  writeFileSync(
    index,
    `<!doctype html><meta http-equiv="refresh" content="0; url=/docs/getting-started/" />`,
  )
  files.push(index)
  const publicDir = join(SITE, "public")
  cpSync(join(REPO, "docs", "assets"), join(publicDir, "docs", "assets"), { recursive: true })
  cpSync(join(REPO, "llms.txt"), join(publicDir, "llms.txt"))
  return files
}

/** Vite plugin: build the pages before Vite reads its inputs, and rebuild them on change in dev. */
export function docs(): Plugin {
  return {
    name: "tiga-docs",
    async config() {
      const files = await buildDocs()
      const input = Object.fromEntries(
        files.map((file) => [relative(SITE, file).replaceAll("\\", "/"), file]),
      )
      return { build: { rollupOptions: { input } } }
    },
    configureServer(server) {
      const sources = PAGES.map((page) => join(REPO, page.source))
      for (const source of sources) {
        watch(source, () => {
          void buildDocs().then(() => server.ws.send({ type: "full-reload" }))
        })
      }
    },
  }
}
