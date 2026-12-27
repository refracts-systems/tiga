import { existsSync, readFileSync } from "node:fs"
import { pages } from "../library.mjs"

/**
 * The page that shows an example, a guide before a reference, and which of its
 * levels need WebGPU: `{ page, needs }`.
 */
export function usedOn(example) {
  for (const page of pages) {
    const file = `src/content${page.href.slice(0, -1)}.mdx`
    if (!existsSync(file)) continue
    const tag = new RegExp(`<Stage[^>]*example="${example}"[^>]*>`).exec(readFileSync(file, "utf8"))
    if (tag) return { page, needs: /needs="([^"]+)"/.exec(tag[0])?.[1] ?? "" }
  }
  // Steps.astro shows this one.
  const first = pages.find((page) => page.href === "/learn/first-scene/")
  return { page: example === "first-scene" ? first : undefined, needs: "" }
}
