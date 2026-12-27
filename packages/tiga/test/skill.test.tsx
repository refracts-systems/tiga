import { existsSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { createSignal, flush } from "solid-js"
import { PerspectiveCamera, Scene, type BoxGeometry } from "three"
import { describe, expect, it } from "vitest"
import { catalogue, createEvents, errors, render, rootOf, type RendererNode } from "solid-tiga"

// The skill in packages/tiga/skills is read by agents instead of the code, so
// a wrong claim there becomes a wrong program. These tests keep its names and
// the behaviors it teaches true.

const root = fileURLToPath(new URL("../../../", import.meta.url))
const text = readFileSync(`${root}packages/tiga/skills/solid-tiga/SKILL.md`, "utf8")

describe("skills/solid-tiga", () => {
  it("has the frontmatter agents load it by", () => {
    expect(text.startsWith("---\nname: solid-tiga\ndescription: ")).toBe(true)
  })

  it("names only catalogue tags, besides primitive and the extend() example", () => {
    const allowed = new Set(["primitive", "orbitControls"])
    const tags = [...text.matchAll(/<([a-z][A-Za-z]*)\b/g)].map((match) => match[1] ?? "")
    expect(tags.filter((tag) => !(tag in catalogue) && !allowed.has(tag))).toEqual([])
  })

  it("names only error codes that exist", () => {
    const codes = [...text.matchAll(/TIGA_E\d{3}/g)].map((match) => match[0])
    expect(codes.filter((code) => !(code in errors))).toEqual([])
  })

  // The skill ships in the npm package, where repo paths do not exist, so it
  // links to GitHub and to the docs site instead. Both must still resolve.
  it("links to GitHub files that exist in this repo", () => {
    const blob = "https://github.com/refracts-systems/tiga/blob/main/"
    const paths = [...text.matchAll(/\]\((https:\/\/github\.com[^)]+)\)/g)].map((match) => {
      const url = match[1] ?? ""
      return url.startsWith(blob) ? url.slice(blob.length) : url
    })
    expect(paths.length).toBeGreaterThan(2)
    expect(paths.filter((path) => !existsSync(root + path))).toEqual([])
  })

  it("links to docs site pages that exist", () => {
    // The package READMEs link there too. A published one can't change, so the
    // site keeps each of these addresses: `moved` in site/src/library.mjs.
    const readmes = ["tiga", "web", "vite", "test"].map((name) =>
      readFileSync(`${root}packages/${name}/README.md`, "utf8"),
    )
    const pages = [text, ...readmes].flatMap((source) =>
      [...source.matchAll(/https:\/\/solid-tiga\.xyz(\/[^)"\s]*)/g)].map((match) => match[1] ?? ""),
    )
    expect(pages.length).toBeGreaterThan(10)
    const site = readFileSync(`${root}site/src/library.mjs`, "utf8")
    const missing = pages.filter((page) => page !== "/llms.txt" && !site.includes(`"${page}":`))
    expect(missing).toEqual([])
  })

  it("does not send readers to repo paths, which npm users do not have", () => {
    expect(text).not.toMatch(/`(?:packages|docs)\/[\w./-]+\.(?:ts|md)`|at the repo root/)
  })
})

describe("what the skill teaches", () => {
  it("a ref's node follows an args rebuild; a saved node.object does not", () => {
    const [size, setSize] = createSignal(1)
    let node: RendererNode<BoxGeometry> | undefined
    const dispose = render(
      () => (
        <mesh>
          <boxGeometry ref={(n: RendererNode<BoxGeometry>) => (node = n)} args={[size(), 1, 1]} />
        </mesh>
      ),
      rootOf(new Scene()),
    )
    flush()
    const saved = node?.object
    setSize(2)
    flush()
    expect(node?.object.parameters.width).toBe(2)
    expect(saved?.parameters.width).toBe(1)
    dispose()
  })

  it("a handler prop is reactive: onClick={on() ? a : b} swaps the handler", () => {
    const scene = new Scene()
    const camera = new PerspectiveCamera(50, 1, 0.1, 100)
    camera.position.set(0, 0, 5)
    camera.lookAt(0, 0, 0)
    const [first, setFirst] = createSignal(true)
    const clicks: string[] = []
    const a = (): void => void clicks.push("a")
    const b = (): void => void clicks.push("b")
    const dispose = render(
      () => (
        <mesh onClick={first() ? a : b}>
          <boxGeometry />
        </mesh>
      ),
      rootOf(scene),
    )
    flush()
    const events = createEvents({
      scene,
      camera: () => camera,
      size: () => ({ width: 100, height: 100 }),
    })
    const click = (): void => {
      for (const type of ["down", "up"] as const) {
        events.handle({ type, x: 50, y: 50, pointerId: 1, pointerType: "mouse", buttons: 0 })
      }
    }
    click()
    setFirst(false)
    flush()
    click()
    expect(clicks).toEqual(["a", "b"])
    dispose()
  })
})
