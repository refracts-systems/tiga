import { mcpPlugin } from "../src/mcp.ts"
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, expect, test } from "vitest"

let root = ""
afterEach(() => rm(root, { recursive: true, force: true }))

const included = (): unknown => {
  const config = mcpPlugin().config as unknown as (config: { root: string }) => unknown
  return config({ root })
}

test("an installed @solid-tiga/web has its /mcp entry optimized before the first page", async () => {
  root = await mkdtemp(join(tmpdir(), "tiga-mcp-deps-"))
  await mkdir(join(root, "node_modules/@solid-tiga/web"), { recursive: true })
  expect(included()).toEqual({ optimizeDeps: { include: ["@solid-tiga/web/mcp"] } })
})

test("a linked one, or none, is left to Vite: bundling it would copy solid-tiga", async () => {
  root = await mkdtemp(join(tmpdir(), "tiga-mcp-deps-"))
  expect(included()).toBeUndefined()
  await mkdir(join(root, "packages/web"), { recursive: true })
  await mkdir(join(root, "node_modules/@solid-tiga"), { recursive: true })
  await symlink(join(root, "packages/web"), join(root, "node_modules/@solid-tiga/web"), "junction")
  expect(included()).toBeUndefined()
})
