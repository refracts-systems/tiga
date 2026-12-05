import { existsSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { catalogue } from "solid-tiga"

// llms.txt is read by agents that cannot see the repo, so a dead link or a
// stale fact misleads them without anyone noticing. Keep it honest here.

const root = fileURLToPath(new URL("../../../", import.meta.url))
const text = readFileSync(`${root}llms.txt`, "utf8")
const prefix = "https://raw.githubusercontent.com/refracts-systems/tiga/main/"

describe("llms.txt", () => {
  it("follows the llms.txt shape: a title, a summary, then link sections", () => {
    const lines = text.split("\n")
    expect(lines[0]).toBe("# Tiga")
    expect(lines.find((line) => line.startsWith("> "))).toBeDefined()
    expect(text).toContain("\n## Docs\n")
    expect(text).toContain("\n## Optional\n")
  })

  it("links only to files that exist in this repo", () => {
    const links = [...text.matchAll(/\]\((https:[^)]+)\)/g)].map((match) => match[1] ?? "")
    expect(links.length).toBeGreaterThan(5)
    const broken = links.filter(
      (link) => !link.startsWith(prefix) || !existsSync(root + link.slice(prefix.length)),
    )
    expect(broken).toEqual([])
  })

  it("names only tags that are in the catalogue", () => {
    const tags = [...text.matchAll(/<([a-z][A-Za-z]*)\b/g)].map((match) => match[1] ?? "")
    // <primitive> is built into the renderer, not a catalogue class.
    expect(tags.filter((tag) => !(tag in catalogue) && tag !== "primitive")).toEqual([])
  })
})
