<p align="center">
  <a href="https://solid-tiga.xyz"><img src="https://raw.githubusercontent.com/refracts-systems/tiga/main/docs/assets/web.svg" width="960" alt="@solid-tiga/web: a canvas standing in a page, with an orange box under the pointer." /></a>
</p>

<p align="center">
  <a href="https://solid-tiga.xyz/docs/web/">Docs</a> ·
  <a href="https://solid-tiga.xyz/docs/troubleshooting/">Troubleshooting</a> ·
  <a href="https://www.npmjs.com/package/solid-tiga">solid-tiga</a> ·
  <a href="https://github.com/refracts-systems/tiga/blob/main/CHANGELOG.md">Changelog</a>
</p>

# @solid-tiga/web

The browser side of [Tiga](https://solid-tiga.xyz), a three.js renderer for Solid 2. It gives
you `<Canvas>`: drop your Tiga JSX inside it and you get three's `WebGPURenderer`, a scene, a
camera, a frame loop and pointer events.

## Install

```sh
npm install @solid-tiga/web solid-tiga solid-js @solidjs/universal three
npm install -D @solid-tiga/vite
```

## Example

```jsx
import { Errored } from "solid-js"
import { Canvas } from "@solid-tiga/web"

export function App() {
  return (
    <Errored fallback={(error) => <p>{String(error())}</p>}>
      <Canvas background="#14161c">
        <ambientLight />
        <mesh>
          <boxGeometry />
          <meshStandardMaterial color="orange" />
        </mesh>
      </Canvas>
    </Errored>
  )
}
```

Compile the file with [`@solid-tiga/vite`](https://www.npmjs.com/package/@solid-tiga/vite), so
the DOM tags and the Tiga tags each go to the right renderer.

In TypeScript, one file's tags get their types from one place. Set `"jsxImportSource": "solid-tiga"`
in `tsconfig.json` for scene files, and start a `.tsx` file of DOM tags with
`/** @jsxImportSource @solidjs/web */`. Keep the two in separate files: the page holds
`<Canvas><Scene /></Canvas>`, and `Scene` lives in its own file. A `.jsx` file can mix them.

## `<Canvas>` props

These follow React Three Fiber:

- `camera`: a three `Camera`, or props for the default one (`{ position: [0, 2, 5], fov: 60 }`).
  The default is a perspective camera with a 75° field of view at z = 5. `orthographic` switches
  to an orthographic camera.
- `dpr` (default `[1, 2]`), `shadows`, `flat`, `linear`, and `gl` (renderer parameters, or a
  factory that may be async).
- `frameloop`: `"demand"` (default) or `"always"`. In demand mode Tiga draws only when a prop
  changed, a node came or went, the canvas resized, a pointer handler ran, the device pixel ratio
  changed, or a `useFrame` is mounted and running. After changing a three object anywhere else,
  call `useThree().invalidate()`, or `invalidateOn(controls)` for controls. The cases Tiga can't see are listed in
  [the port guide](https://github.com/refracts-systems/tiga/blob/main/docs/r3f-port.md#demand-mode-what-tiga-cant-see).
- The children sit in a `<Loading>` boundary, as R3F wraps them in `<Suspense>`: a model loading
  in the scene never holds the page around the canvas. `loading={<mesh />}` is shown in the scene
  until the first files land.
- `onCreated({ renderer, scene, camera, backend })` runs once the renderer is ready. The first
  frame follows when its shaders are compiled, which on WebGPU doesn't block the page. Shadow maps and
  objects added later compile when they are drawn; see
  [Architecture](https://github.com/refracts-systems/tiga/blob/main/docs/architecture.md#frame-loop-l1).
- `onPointerMissed` fires when a click hits nothing.

Tiga adds:

- `background`: the canvas's CSS background, drawn under a transparent clear so tone mapping
  doesn't darken it.
- `class`, `id` and `aria-label` go on the `<canvas>` element.
- `fallback="webgl2"`: see below.

Every prop is reactive and may come from an async memo. The old value stays until the new one
resolves.

The `<canvas>` fills its parent (`width` and `height` 100%, inline), so give the parent a size.
A parent whose height comes from its siblings, such as a grid item stretched to a row that a text
panel sets, resizes the canvas whenever that text changes, and each resize draws a frame. Size the
parent itself (`height: 60vh`, `aspect-ratio: 16 / 10`) or keep it out of the stretch
(`align-self: start`).

## When WebGPU fails

`<Canvas fallback="webgl2">` draws with three's WebGL 2 backend when the browser has no WebGPU,
or has it but the GPU gives no device, instead of throwing. It is opt-in: without it, `<Canvas>`
stays WebGPU only.

Your scene, TSL materials included, works on both. Compute shaders and storage buffers need WebGPU, and `useStorage()` and `useCompute()` throw `TIGA_E024` without it. To
mount them only on WebGPU, set a signal in `onCreated` from `state.backend` (`"webgpu"` or
`"webgl2"`) and wrap them in `<Show>`.

`<Canvas>` throws to the nearest `<Errored>`:

- `TIGA_E009`: the browser has no WebGPU, and `fallback` is not set or WebGL 2 is missing too.
- `TIGA_E010`: the GPU device or the WebGL context was lost. Phones take WebGL contexts from pages in
  the background, so offer a retry: `reset()` starts again on a new canvas.
- `TIGA_E015`: this GPU adapter lost its device recently. `<Canvas>` refuses it for an hour, so a
  reload doesn't hang a broken driver again. Call `clearGpuResets()` before `reset()` to let the
  user try anyway.

The [troubleshooting page](https://solid-tiga.xyz/docs/troubleshooting/) covers each case.

## Editing the scene in the browser

With `tiga({ editor: true })` in your Vite config, `<Editor>` lets you click an object and drag
it. When you let go, the new value goes into your source file.

```ts
// vite.config.ts
export default defineConfig({ plugins: [tiga({ editor: true })] })
```

```tsx
import { Editor } from "@solid-tiga/web/editor"

;<Canvas>
  <Editor hot={import.meta.hot}>
    <Scene />
  </Editor>
</Canvas>
```

- W, E and R switch between move, rotate and scale. Escape deselects. Ctrl+Z (Cmd+Z) undoes the
  last write, in the page and in the file.
- One scale drag stops at a tenth of the size it started at, and a move stops short of the
  camera's far plane, so an object can't leave your sight.
- A write that can't happen puts the object back, so the page never shows what the file doesn't.
- Only literal values are written: `position={[0, 1, 0]}` changes, `position={pos()}` doesn't.
- A prop that a `{...spread}` sets is refused: the attribute would lose to the spread.
- An element written inside a list callback (`<For>`, `<Index>`, `<Repeat>`, `.map()`) is locked,
  even while the list holds one item, since one edit would change every item. So is one that
  draws more than one object right now (a component used twice). Its gizmo shows but can't be
  dragged, and `onError` says why once, when you select it.
- Pass `onDragChange` to turn your orbit controls off while a drag runs, and `onError` to show
  a refused write.

Other props come from a panel of your own. `onSelect` gives the selected element first, then the
parts attached to its object (its material, its geometry), when they are written in a file:

```tsx
<Editor
  hot={import.meta.hot}
  onSelect={async (targets) => {
    for (const target of targets) {
      const file = await target.read() // { literals: { color: "orange", roughness: 0.4 }, other: ["map"] }
    }
  }}
  onChange={(node, prop, value) => {}} // a commit, an undo, or a write put back
>
```

- `target.preview(prop, value)` shows a value on the page only, for a slider while it moves.
- `target.commit(prop, value)` shows it and writes it to the file. Ctrl+Z undoes it like a drag.
- Only a prop `read()` lists in `literals` can be written. One set some other way stays as it is.
- `target.locked` says why nothing of an element can be written (it is inside `<For>`), so a
  panel can show its fields read only.
- It works on the dev server only. In a build nothing is tagged, so nothing can be selected.

## For coding agents: tiga-mcp

With `tiga({ mcp: true })` in your Vite config, the dev server serves an MCP server at
`/__tiga/mcp`, and `@solid-tiga/web/mcp` answers it from the page open in your browser: the
scene tree, one object's props and values, what asked for each frame, leaks and renderer
stats. The Vite option loads the page module before your app; without it, call
`connectMcp(import.meta.hot)` yourself before the first `<Canvas>` mounts. See the
[`@solid-tiga/vite` README](https://github.com/refracts-systems/tiga/blob/main/packages/vite/README.md#tiga-mcp) for the tools.

## Without `<Canvas>`

`createWebAdapter(canvas)` gives you the pieces on their own: a WebGPU surface, resize events,
pointer input, `requestAnimationFrame` scheduling and asset loading.

MIT
