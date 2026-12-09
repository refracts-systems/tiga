import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { PAGES, REPO, renderMarkdown, rewriteLink } from "../scripts/docs.ts"

describe("docs build", () => {
  it("rewrites links the way the site serves them", () => {
    expect(rewriteLink("troubleshooting.md#gpu", "docs/errors.md")).toBe(
      "/docs/troubleshooting/#gpu",
    )
    expect(rewriteLink("docs/errors.md", "README.md")).toBe("/docs/errors/")
    expect(rewriteLink("../../docs/r3f-port.md", "packages/web/README.md")).toBe("/docs/r3f-port/")
    expect(rewriteLink("llms.txt", "README.md")).toBe("/llms.txt")
    expect(rewriteLink("docs/assets/stack.svg", "README.md")).toBe("/docs/assets/stack.svg")
    expect(rewriteLink("packages/tiga/src/loop.ts", "README.md")).toBe(
      "https://github.com/refracts-systems/tiga/blob/main/packages/tiga/src/loop.ts",
    )
    expect(rewriteLink("https://example.com/a.md", "README.md")).toBe("https://example.com/a.md")
    expect(rewriteLink("#tiga_e015", "docs/errors.md")).toBe("#tiga_e015")
  })

  it("has a source for every page", () => {
    for (const page of PAGES)
      expect([page.source, existsSync(join(REPO, page.source))]).toEqual([page.source, true])
  })

  it("leaves no relative .md link and gives error codes their anchors", async () => {
    for (const page of PAGES) {
      const { html } = await renderMarkdown(
        readFileSync(join(REPO, page.source), "utf8"),
        page.source,
      )
      const relative = [...html.matchAll(/href="([^"]+\.md(?:#[^"]*)?)"/g)]
        .map((m) => m[1])
        .filter((href) => !href!.startsWith("http"))
      expect({ [page.source]: relative }).toEqual({ [page.source]: [] })
    }
    const errors = await renderMarkdown(
      readFileSync(join(REPO, "docs/errors.md"), "utf8"),
      "docs/errors.md",
    )
    expect(errors.html).toContain('id="tiga_e015"')
  })
})
