import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, it } from "vitest"

// three/tsl is a second entry's cost: an app without shaders must not load it.

const src = fileURLToPath(new URL("../src/", import.meta.url))

it("only solid-tiga/tsl imports three/tsl", () => {
  const files = readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file))
    .filter((file) =>
      /from "(three\/tsl|\.\.?\/tsl\/[^"]*)"/.test(readFileSync(join(src, file), "utf8")),
    )
    .map((file) => relative(".", file).replaceAll("\\", "/"))
  expect(files.length).toBeGreaterThan(0)
  expect(files.filter((file) => !file.startsWith("tsl/"))).toEqual([])
})
