# @solid-tiga/vite

A Vite plugin for [Tiga](https://tiga.rickyraz.com) apps. It lets one file hold both DOM tags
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
- `editor: true`: on the dev server, tag each Tiga element with its file, line and column, and
  write edits from `<Editor>` (`@solid-tiga/web/editor`) back into the file. Builds are unchanged.
- `devtools`: on the dev server, mount the solid-start-devtools dock, as SolidStart does. Unset, it
  mounts when your package.json lists `@solidjs/start-devtools`. `true` throws
  [`TIGA_E022`](../../docs/errors.md#tiga_e022) without it, and `false` turns it off.

## Devtools

Install the dock and run the dev server:

```sh
pnpm add -D @solidjs/start-devtools
```

On the dev server, `tiga()` names each effect Solid compiles for Tiga by what it writes, such as
`mesh.position, meshStandardMaterial.color`. Solid's compiler names the effects of DOM elements
this way, but not those of Tiga elements. With the names, the dock's Timeline shows which props
a click changed and why, and the reactivity graph labels the effects. Builds carry no names.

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
