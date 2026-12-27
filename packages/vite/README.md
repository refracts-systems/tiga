<p align="center">
  <a href="https://solid-tiga.xyz"><img src="https://raw.githubusercontent.com/refracts-systems/tiga/main/docs/assets/vite.svg" width="960" alt="@solid-tiga/vite: one sheet of code. The left half is flat, the right half stands up as blocks." /></a>
</p>

<p align="center">
  <a href="https://solid-tiga.xyz/docs/vite/">Docs</a> ·
  <a href="https://solid-tiga.xyz/docs/errors/">Errors</a> ·
  <a href="https://www.npmjs.com/package/solid-tiga">solid-tiga</a> ·
  <a href="https://github.com/refracts-systems/tiga/blob/main/CHANGELOG.md">Changelog</a>
</p>

# @solid-tiga/vite

A Vite plugin for [Tiga](https://solid-tiga.xyz) apps. It lets one file hold both DOM tags
(`<div>`, `<button>`) and three.js tags (`<mesh>`, `<boxGeometry>`), and compiles each kind for the
right renderer.

## Install

```sh
npm install -D @solid-tiga/vite @solidjs/vite-plugin vite
```

```ts
// vite.config.ts
import { tiga } from "@solid-tiga/vite"
import { defineConfig } from "vite"

export default defineConfig({ plugins: [tiga()] })
```

That's all most apps need.

## How it decides

`tiga()` wraps `@solidjs/vite-plugin` and compiles with `generate: "dynamic"`. HTML, SVG and
MathML tags go to `@solidjs/web`. Every other tag goes to `solid-tiga`. A component such as
`<Canvas>` connects the two, but a DOM tag placed directly inside a Tiga tag is a compile error.

## Options

- `tigaTags: ["line"]`: a few names are both DOM or SVG tags and three classes (`audio`, `line`,
  `path`, `source`). They compile for the DOM unless you list them here.
- `domTags: ["my-widget"]`: custom elements aren't in Solid's lists, so add them here.
- `dom: false`: compile everything for Tiga, for apps with no DOM (NativeScript).
- `editor: true`: on the dev server, tag each Tiga element with its file, line and column (and
  the list it is written in, if any), and write edits from `<Editor>` (`@solid-tiga/web/editor`)
  back into the file. Builds are unchanged.
- `devtools`: on the dev server, mount the solid-start-devtools dock, as SolidStart does. Unset, it
  mounts when your package.json lists `@solidjs/start-devtools`. `true` throws
  [`TIGA_E022`](https://github.com/refracts-systems/tiga/blob/main/docs/errors.md#tiga_e022) without it, and `false` turns it off.
- `mcp: true`: on the dev server, serve tiga-mcp at `/__tiga/mcp`, so a coding agent can read the
  scene an open page draws. See [tiga-mcp](#tiga-mcp). Builds are unchanged.

## Devtools

Install the dock and run the dev server:

```sh
pnpm add -D @solidjs/start-devtools
```

On the dev server, `tiga()` names each effect Solid compiles for Tiga by what it writes, such as
`mesh.position, meshStandardMaterial.color`. Solid's compiler names the effects of DOM elements
this way, but not those of Tiga elements. With the names, the dock's Timeline shows which props
a click changed and why, and the reactivity graph labels the effects. Builds carry no names.

## tiga-mcp

An MCP server inside the dev server. A coding agent asks it about the scene, the server asks
the page open in your browser over Vite's HMR channel, and the page answers. Turn it on:

```ts
export default defineConfig({ plugins: [tiga({ mcp: true })] })
```

The dev server prints the address when it starts. For Claude Code:

```sh
claude mcp add --transport http tiga http://localhost:5173/__tiga/mcp
```

Open the app in a browser, then ask the agent. Its tools only read:

- `scene_tree`: the three.js scene, one line per object: id, JSX tag, three class, component,
  and `file:line:column` with `editor: true`. `depth` and `maxNodes` keep it short. Each
  `useUniform()` is under the material that uses it, with its value and the code it follows.
- `find_objects`: objects whose name, class, tag, component or file contains a query. `uniform`
  finds every uniform.
- `inspect_object`: one object's props as written and the values three holds now.
- `frame_trace`: what asked for each frame over a while, for a demand scene that never rests.
- `leaks`: geometries, materials and textures that left the scene without `dispose()`.
- `renderer_stats`: backend, frame loop, size and `renderer.info`.
- `list_pages`: the open tabs, when there are several.

It needs `@solid-tiga/web`. Every `<Canvas>` mounts an inspector around its scene and watches for
leaks from the start, so the dev page pays a little per element. The route answers no page
from another site: a request with an `Origin` outside this machine gets a 403. Ids reset when
the page reloads. A hidden tab runs no frames, so `frame_trace` says so instead of guessing.

## `<T is>`

`tiga()` compiles `<T is={Mesh}>` into a plain tag when `is` names an import (`is={Mesh}`,
`is={THREE.Mesh}`), so the element gets one binding per prop, like `<mesh>`. A dynamic `is`, or
an import name that some scope declares again, stays the `<T>` component.

## Limits

- Client builds only. `ssr` and `start` throw `TIGA_E006`.
- `tigaSolidOptions()` returns the compiler options, if you'd rather wire `@solidjs/vite-plugin`
  yourself. Prefer `tiga()`: `@solidjs/compiler` 2.0.x imports `setProperty` from the wrong
  package for a DOM `<select value={x()}>`, and `tiga()` fixes that import for you.

MIT
