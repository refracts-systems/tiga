---
summary: "Every error Tiga throws has a code. Here is what each one means, and how to fix it."
source: "packages/tiga/src/errors.ts"
edit: "docs/errors.md"
next: "/web/"
---

<!-- Written by scripts/make-errors.mjs. Change docs/errors.md instead. -->

An error looks like this: `TIGA_E008: scale is not a value its set() can use. Fix: …`. It is a `TigaError`, with the code on `error.code` and the advice on `error.fix`. A code never gets another meaning.

## TIGA_E001

**`<tag>` is not in the catalogue.** The JSX tag has no three.js class behind it.

Fix: use a tag from the catalogue (`packages/tiga/src/catalogue.ts`), or register the class with
`extend({ ClassName })` before rendering. The JSX types reject unknown tags, so this usually means a
cast or a `// @ts-expect-error` hid it, or the file is plain `.jsx`. When a catalogue tag is close
to the misspelt one, the message says so: `Did you mean <boxGeometry>?`. Otherwise the hint names
the `extend()` call that would register it.

## TIGA_E002

**`<child>` inside `<parent>` cannot be nested without an attach prop.** An Object3D child only
goes into another Object3D's children. Materials, geometries and textures attach to a property
instead, and Tiga guesses `material`, `geometry` or `map` when it can; other plain objects, such as
controls, need no attach.

Fix: add `attach="propertyName"` to the child.

## TIGA_E003

**The renderer was given a node it did not create.** Something other than compiled Tiga JSX reached
`insertNode`, often a DOM node from a file compiled for `@solidjs/web`.

Fix: pass JSX compiled for Tiga, or wrap a three object with `rootOf()`.

## TIGA_E004

**`render()` needs an Object3D root.**

Fix: `render(() => <mesh />, rootOf(scene))`, where `scene` is a `THREE.Scene` or any `Object3D`.

## TIGA_E005

**This platform adapter does not provide a feature.** For example `@solid-tiga/test` has no GPU surface
yet, and a browser without WebGPU has no WebGPU context.

Fix: use an adapter that provides it, such as `@solid-tiga/web` in a WebGPU browser, or stub the feature
in the test.

## TIGA_E006

**`@solid-tiga/vite` was given `ssr` or `start`.** The plugin compiles one file for two renderers
(`generate: "dynamic"`), and Solid's compiler has no server output for that mode. A server build
would import the client-only `template` and `insert` from `@solidjs/web`.

Fix: remove the option and render the Tiga scene on the client. If the app needs server rendering
for its DOM pages, build those pages with `@solidjs/vite-plugin` directly.

## TIGA_E007

**`renderTest()` found no WebGPU adapter.** `@solid-tiga/test` renders through Dawn, Chrome's
WebGPU engine, from the `webgpu` npm package. Either that package is not installed, or Dawn found no
GPU driver. Dawn on npm does not bundle a software renderer, so a Linux machine without a GPU (most
CI runners) needs Mesa's software Vulkan driver, lavapipe. Windows falls back to WARP on its own.

Fix: `pnpm add -D webgpu`. On Linux: `sudo apt-get install -y mesa-vulkan-drivers`.

## TIGA_E008

**A prop value is not one its `set()` can use.** Vectors, eulers and colors are mutated with
`set()`, and three does not check what it is given: `scale={[2]}` leaves y undefined, a string
position leaves NaN, and an unknown color name is ignored with a console warning. The object then
draws wrong or not at all, with no error. Tiga checks the result and throws instead.

In production (`NODE_ENV === "production"`) the post-`set()` `toArray` / finite-axis scan and the
unknown color-name check are skipped so hot prop paths do not allocate; invalid values then behave
as three does (silent NaN / ignored color). Development and test builds still throw.

A `useUniform()` source follows the same rules, and its message names the uniform and component. A
value of another type than the uniform's is `TIGA_E023`.

Fix: pass one number per `set()` argument (`position={[x, y, z]}`), one number for every axis
(`scale={2}`), or a color three knows: a CSS name (`"orange"`), a hex string (`"#f2994a"`) or
number (`0xf2994a`), or `rgb()` / `hsl()`.

## TIGA_E009

**`<Canvas>` found no WebGPU.** The browser has no `navigator.gpu`, `requestAdapter()` returned
`null` or failed, or the adapter gave no device and three's `WebGPURenderer` fell back to WebGL.
Tiga is WebGPU first, so `<Canvas>` stops here instead of drawing through WebGL. The message names
which of these it was.

Fix: to draw anyway, set `<Canvas fallback="webgl2">`: in all these cases it uses three's WebGL 2
backend instead of throwing. `useThree().backend` then reads `"webgl2"`, and compute and storage
buffers aren't available. If the message goes on with "WebGL 2 did not start either", the browser
has neither: hardware acceleration is off, or the GPU is blocked. Show a picture or a message there.

To get WebGPU, open the page in a browser with WebGPU and check `chrome://gpu`. On a laptop with two GPUs,
give the browser the high-performance GPU in the OS graphics settings; see
[troubleshooting](/learn/troubleshooting/#the-canvas-stays-empty-and-the-gpu-driver-resets-laptops-with-two-gpus).

## TIGA_E010

**The GPU device was lost.** The driver reset (a Windows TDR, for example) or the browser took the
device back. `<Canvas>` stops its frame loop, disposes the renderer and throws this to the nearest
`<Errored>`, so the canvas does not stay blank without a word. The message carries three's reason
and message.

Fix: remount the `<Canvas>` (call `reset` in the `<Errored>` fallback) or reload the page. If it
repeats, the driver is resetting: see [troubleshooting](/learn/troubleshooting/).

## TIGA_E011

**`useFrame()` or `useThree()` was called outside a `<Canvas>`.** Both read the canvas's scene,
camera, renderer and frame loop from Solid context, which `<Canvas>` and `renderTest()` provide to
the components inside them. A component rendered with a plain `render(code, rootOf(scene))` has no
canvas above it. Calling either hook from an event handler, an effect or a timer also fails: context
is read while the component is set up.

Fix: render the component inside `<Canvas>` (or `renderTest()` in a test), and call the hook in
the component body.

## TIGA_E012

**An attach path runs into nothing.** `attach="material.map"` walks the parent's `material`, then
sets `map` on it. The message names the step that was `undefined` or `null`, for example
`group.material is undefined` when a texture with that path sits inside a `<group>`.

Fix: name properties that exist on the parent. A dash works like a dot (`material-map`, the R3F
spelling), and a number is an array index (`material-0`). Put the child inside the element that
owns the property, after the child that sets it.

## TIGA_E013

**`<primitive>` got something that is not an object**, such as a string or a number. `undefined`
and `null` are allowed: the primitive shows nothing until the object arrives, so
`object={gltf()?.scene}` works while a model loads.

Fix: pass a three object you created or loaded: `<primitive object={gltf.scene} />`.

## TIGA_E014

**`extend()` got a value that is not a class.** Usually an import that resolved to `undefined`,
such as a named import from the wrong path, or an instance instead of its constructor.

Fix: pass constructors by name: `extend({ OrbitControls })` with
`import { OrbitControls } from "three/addons/controls/OrbitControls.js"`.

## TIGA_E015

**`<Canvas>` did not start because this GPU reset recently.** The message names the adapter, as
Chrome reports it (`amd gcn-5`), and how long ago. A reset is a device loss caused by the driver,
or a start whose page died before two seconds of frames. A reload while frames still run is not a
reset: `<Canvas>` forgets the start on `pagehide` when it had drawn nothing yet, or when its last
frame ended under 250 ms before. A reload while the frames had stalled still counts. Two canvases
that start on one page do not count against each other, and neither do two windows of one site: a
page holds a [Web Lock](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API) while it
starts, and the browser frees it when the page dies. Plain http has no Web Locks (localhost does);
there, a window opened within two seconds of another can still be refused.
A hidden tab writes no record: its frames do not run until it is shown, and it guards its start
then. Chrome often leaves the adapter unnamed; then every adapter on the machine shares one record.
`<Canvas>` records resets in localStorage,
because a driver that hung once usually hangs again on the same work, and every hang freezes the
machine for seconds and brings Chrome closer to turning hardware acceleration off.

Fix: give the browser the discrete GPU (see
[troubleshooting](/learn/troubleshooting/#the-canvas-stays-empty-and-the-gpu-driver-resets-laptops-with-two-gpus)),
then call `clearGpuResets()` from `@solid-tiga/web` and reset the `<Errored>`. The record expires
after an hour. The demos' "Try anyway" button does both.

## TIGA_E016

**A loader could not load a file**, after every retry. The message names the loader class, the
URL, the number of attempts and the last error, which is also `error.cause`. `useLoader()` tries
three times with backoff by default; an HTTP 4xx other than 408 and 429 fails at once. A dev server
that answers a missing file with `index.html` makes the loader fail to parse instead.

Fix: check the URL and that the server sends the file (open it in the browser). Inside
`<Errored>`, call `reset` to load it again; the failed load has left the cache.

## TIGA_E017

**An object's `dispose()` threw** while Tiga released a removed subtree. Tiga catches it, releases
the rest of the subtree anyway, and reports every failure once in the console, since disposal runs a
microtask after removal with no `<Errored>` above it. The message names each tag and its error; the
error, or an array of them, is `error.cause`.

three's `OrbitControls` is the known case: its `dispose()` calls `disconnect()`, which reads
`domElement` and throws when the controls were never connected, for example when a canvas unmounts
before its first frame.

Fix: give the object the setup its `dispose()` expects (`controls.connect(element)`), or report the
bug to the library that owns the class.

## TIGA_E018

**A pierced prop path could not be resolved.** Dashed props such as `position-x` and
`material-color` walk into the object like R3F. The message names the element, the prop and where
the walk stopped (for example `material` was `null`, so `color` had nowhere to go).

Fix: name a path that exists (`position-x`, `material-color`). Mount a child material before
`material-color`, or use a whole prop such as `position={[x, y, z]}`.

## TIGA_E019

**Reserved.** This code is unused in 0.1. It was briefly assigned to a deferred
`<Instances>` helper; codes are never reused. Phase 7 may claim a new code if helpers need one.

Fix: if you see this error, report a bug — nothing in the 0.1 API should throw it.

## TIGA_E020

**Frame callbacks wait on each other.** `useFrame(fn, { name, after, before })` orders callbacks
within one phase. The message names the callbacks whose `after` and `before` form a loop, such
as `a` after `b` while `b` is after `a`. The callback that closed the loop is not added.

Fix: remove one of the names so the phase has an order, or move one callback to another phase
(`input`, `fixed`, `update`, `late`).

## TIGA_E021

**A plugin claims a prop it can't have.** Under `<Plugins use={[...]}>`, each prop a plugin lists in
`props` belongs to that plugin alone. The message names the plugin and the prop: either Tiga
reserves it (`args`, `attach`, `dispose`, `ref`, `children`, `object`, event handlers), or
another plugin in the same scope, an outer `<Plugins>` included, claims it too.

Fix: rename the plugin's prop, or keep only one of the two plugins in that scope.

## TIGA_E022

**`tiga({ devtools: true })` can't find the dock.** With `devtools: true`, `@solid-tiga/vite` mounts
the solid-start-devtools dock in the dev page and needs `@solidjs/start-devtools` in the app's
`package.json`. The message names the project root it looked from.

Fix: `pnpm add -D @solidjs/start-devtools`. Or leave `devtools` unset: the dock then mounts when
`package.json` lists the package and stays away when it doesn't.

## TIGA_E023

**A `useUniform()` value is not of the uniform's type.** The type is fixed when the uniform is made,
because the shader is compiled for it: from the first value, or from the type you pass. The message
names the uniform, its component, its type and the value. It throws for:

- a source whose first value gives no type: `undefined`, or an object that isn't a three vector,
  color, `Matrix3` or `Matrix4`;
- a later value of another type, such as a string for a float;
- an array with another number of axes: `[1, 2]` for a `vec3` would keep the old z, and three
  doesn't say so.

Fix: return values of one type, or name it: `useUniform(source, "vec3")`. After that, `undefined`
keeps the last value. A value of the right type that three can't use, such as `NaN` or an unknown
color name, is `TIGA_E008`.

## TIGA_E024

**`useStorage()` or `useCompute()` on WebGL 2.** The canvas draws with three's WebGL 2 backend, from
`<Canvas fallback="webgl2">`. three runs compute there too, but a shader that reads or writes another
element's slot gets wrong numbers without an error, so Tiga stops first. On the first mount the
renderer has not started yet, and the error comes with the first frame, through `<Canvas>`.

Fix: mount the component only on WebGPU. `useThree().backend` is `undefined` while the scene first
mounts and is not a signal, so take it from `onCreated`, which runs before the first frame:

```jsx
const [gpu, setGpu] = createSignal(false)

<Canvas fallback="webgl2" onCreated={(state) => setGpu(state.backend === "webgpu")}>
  <Show when={gpu()} fallback={<StillParticles />}>
    <Particles />
  </Show>
</Canvas>
```

Or drop `fallback="webgl2"`: `<Canvas>` then throws `TIGA_E009` where there is no WebGPU.

## TIGA_E025

**`useCompute()` got no compute node.** The function you give it returns something else, often the
`Fn(...)()` call without `.compute(count)`, or nothing. The message names the component and what
came back.

Fix: return `Fn(() => { ... })().compute(count)`.

## TIGA_E026

**The `gl` prop made something that is not a `WebGPURenderer`.** Most often it is three's
`WebGLRenderer`, from a React Three Fiber app. Tiga draws with `WebGPURenderer` only, also on WebGL 2.

Fix: return `new WebGPURenderer(defaults)` from `three/webgpu`, and add `fallback="webgl2"` for
browsers without WebGPU. GLSL in a `ShaderMaterial` has to become TSL:
[troubleshooting](/learn/troubleshooting/#a-shader-draws-on-webgpu-and-not-on-webgl-2-or-the-other-way-around).
