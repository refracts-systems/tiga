// Writes src/content/core/errors.md from docs/errors.md, which the error messages
// link to: the codes in order, and the links pointing into this site.
import { readFileSync, writeFileSync } from "node:fs"

const pages = {
  "troubleshooting.md": "/learn/troubleshooting/",
  "r3f-port.md": "/learn/from-r3f/",
  "errors.md": "/core/errors/",
  "typegpu.md": "/learn/typegpu/",
  "architecture.md": "https://github.com/refracts-systems/tiga/blob/main/docs/architecture.md",
}

export function errorsPage() {
  const [, ...parts] = readFileSync("../docs/errors.md", "utf8")
    .replaceAll("\r\n", "\n")
    .replace(/\]\(([a-z0-9.-]+\.md)(#[^)]*)?\)/g, (link, file, anchor = "") => {
      if (!pages[file]) throw new Error(`docs/errors.md links to ${file}, which has no page`)
      return `](${pages[file]}${anchor})`
    })
    .split(/^## /m)
  const codes = parts.toSorted().map((part) => `## ${part.trim()}\n`)
  return `---
summary: "Every error Tiga throws has a code. Here is what each one means, and how to fix it."
source: "packages/tiga/src/errors.ts"
edit: "docs/errors.md"
next: "/web/"
---

<!-- Written by scripts/make-errors.mjs. Change docs/errors.md instead. -->

An error looks like this: \`TIGA_E008: scale is not a value its set() can use. Fix: …\`. It is a \`TigaError\`, with the code on \`error.code\` and the advice on \`error.fix\`. A code never gets another meaning.

${codes.join("\n")}`
}

if (process.argv[1]?.endsWith("make-errors.mjs")) {
  writeFileSync("src/content/core/errors.md", errorsPage())
}
