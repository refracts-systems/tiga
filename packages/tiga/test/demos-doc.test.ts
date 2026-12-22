import { readdirSync, readFileSync } from "node:fs"
import { expect, it } from "vitest"

// The demos README is how agents find a pattern; three demos were once missing.

const demos = new URL("../../../examples/demos/", import.meta.url)

it("lists every demo file in the demos README", () => {
  const readme = readFileSync(new URL("README.md", demos), "utf8")
  const listed = [...readme.matchAll(/^\| `#\w+`\s*\| `(\w+\.jsx)`/gm)].map((match) => match[1])
  expect(listed.toSorted()).toEqual(readdirSync(new URL("src/demos/", demos)).toSorted())
})
