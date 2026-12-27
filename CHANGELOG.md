# Changelog

All packages release together at one version. Versions before 0.1 may break anything.

## 0.3.2 (2026-12-27)

One fix. Nothing to change in your app.

### Changed

- The docs site is now [solid-tiga.xyz](https://solid-tiga.xyz). Each package's `homepage`, README and
  the skill point there.

### Fixed

- Two windows of one site that start a `<Canvas>` within two seconds of each other both start. The
  second took the first for a crashed page and threw `TIGA_E015`, for an hour. It uses Web Locks, so
  on plain http (other than localhost) it can still happen.

## 0.3.1 (2026-12-27)

Fixes only. Nothing to change in your app.

### Fixed

- Two `<Canvas>` on one page both start. The second one took the first for a crashed page and threw
  `TIGA_E015`, for an hour.
- A page that reloads or moves on before its tenth frame no longer counts as a GPU reset, so quick
  reloads by a dev server don't block the canvas with `TIGA_E015`.
- `createPortal()` asks a `frameloop="demand"` canvas for a frame when its children move to another
  container, change or go. Until now they showed with the next frame that something else asked for.
- `useThree().viewport().dpr` changes together with the `dpr` prop of `<Canvas>`. It came one flush
  late, and Solid warned about it in development (`EFFECT_RELAY_TEAR`).
- `TIGA_E026` names three's `WebGLRenderer` in a production build too, where the class has another name.
- With `tiga({ editor: true })`, deleting a file in the project no longer shows an `ENOENT` error over
  the page.

## 0.3.0 (2026-12-27)

Everything since 0.2.2, in short; the beta sections below have the details.
Upgrading: [From 0.2 to 0.3](https://github.com/refracts-systems/tiga/blob/main/docs/migrating-0.3.md).

### Breaking

- In `<Canvas>`, `onPointerMove` runs once per frame with the last position, not once per move the
  browser sends. The moves between are in `event.coalesced`.
- On WebGPU, `useFrame` starts with the frame that shows, after the first shaders have compiled.

### New

- **`solid-tiga/tsl`:** `useUniform()` is a TSL uniform that follows a signal, `time` and `deltaTime`
  keep a demand canvas drawing while a shader moves, and `useStorage()` and `useCompute()` run compute
  shaders and free them (WebGPU only).
- **TypeGPU:** [a recipe](https://github.com/refracts-systems/tiga/blob/main/docs/typegpu.md) for
  shaders in TypeScript. It needs no adapter.
- **Inspector and tiga-mcp** list a material's uniforms, and `inspector.preview()` edits the page live.
- In development, a material that gets a new TSL node frame after frame is reported with the fix.

### Faster

- `<Canvas>` compiles the first frame's shaders without freezing the page (WebGPU). With eight heavy
  materials on an NVIDIA Ampere laptop GPU, the longest freeze fell from 4.7 s to 17 ms.

### Fixed since 0.2.2

- A material flag, texture or TSL node that changes after the first draw is drawn.
- `args` that read something reach the constructor, so the object is built once.
- Errors and reports name your component inside `<For>`, `<Loading>` and the like, and tiga-mcp's
  `find_objects` works in a scene with a texture.

### Fixed since 0.3.0-beta.3

- `useLoader()` frees the skeletons, shadow maps and instanced meshes of a glTF file with its last
  user. With three 0.188, each load of an animated model left its bone texture on the GPU.
- `args` that throw show their own error in `<Errored>`. `<T is={OrbitControls} args={[camera,
  three.renderer.domElement]} />`, before the renderer exists, said `Cannot read properties of
  undefined (reading 'position')`, from the class built without its arguments.
- `renderTest()` draws a light whose `intensity` or `color` changed. It went on drawing the first
  values, because three updates lights once per frame number and nothing counted frames in Node.
  `<Canvas>` was not affected.
- three's `compileAsync()` works under `renderTest()`. In Node it threw `requestAnimationFrame is not
  defined` once a compile took longer than 8 ms.

- `<Canvas fallback="webgl2">` draws wherever WebGL 2 works. It showed an error when
  `requestAdapter()` failed, or when the adapter gave no device.
- A retry after a lost GPU or WebGL context starts on a new canvas. It failed with `Cannot read
  properties of null`, because a canvas keeps its first context for life.
- `<Canvas>` gives its WebGL context back when it unmounts, so a page that opens many does not lose
  the oldest.
- A device lost while the renderer starts is `TIGA_E010`, not an empty canvas. One lost after the
  canvas unmounted, or a WebGL context the browser takes back later on, no longer blocks the next
  start for an hour (`TIGA_E015`).
- With neither WebGPU nor WebGL 2, the error is `TIGA_E009` and says so. A `gl` factory that returns
  three's `WebGLRenderer` is the new `TIGA_E026`.

### Checked

- WebGL 2 against WebGPU, in headless Chrome on a software GPU: 47 random scenes with 658 changes
  drew the same on both.
- In Chrome on an NVIDIA GPU, and in headless Chrome on a software GPU. No other GPU, and neither
  Safari nor Firefox, was tried for this release; please report what you see.

## 0.3.0-beta.3 (2026-12-25)

A faster first frame on WebGPU. Published under the `next` tag; `latest` stays on 0.2.

### Faster

- On WebGPU, `<Canvas>` compiles the shaders of the first frame with three's `compileAsync()`, side by
  side and off the main thread, instead of one by one while the page is frozen. On an NVIDIA Ampere
  laptop GPU, with eight heavy materials, the longest freeze falls from 4.7 s to 17 ms, and the scene
  shows after 1.2 s instead of 4.7 s. A scene with one light material shows about one frame later.
  `useFrame` first runs with the frame that shows, so its clock no longer counts the compile. Shadow
  maps, objects added later and WebGL 2 still compile when they are drawn. There is nothing to turn on.

## 0.3.0-beta.2 (2026-12-25)

Two fixes from building an app on beta.1. Published under the `next` tag; `latest` stays on 0.2.

### Fixed

- `args` that read something reach the constructor: `args={[three.camera]}` on `<orbitControls>`
  threw `Cannot read properties of undefined`, because the class was built once without arguments
  first. Such an element is now built once, and its `ref` gets that object, not one already replaced.
  Needs `@solid-tiga/vite`; next to a `{...spread}` nothing changes.
- With `tiga({ mcp: true })`, the first page load on an empty Vite cache no longer reloads and warns
  `Multiple instances of Three.js being imported`.

## 0.3.0-beta.1 (2026-12-25)

Shaders driven by signals (`solid-tiga/tsl`), uniforms in the inspector, and one pointer move per
frame. The 0.3 API freezes here: bug and performance fixes only until 0.3.0. Published under the
`next` tag; `latest` stays on 0.2.

Upgrading: [From 0.2 to 0.3](https://github.com/refracts-systems/tiga/blob/main/docs/migrating-0.3.md).

### Breaking

- In `<Canvas>`, `onPointerMove` runs once per frame with the last position, not once per move the
  browser sends. Order holds: a waiting move comes before a down, up, leave or wheel. The moves
  between are in the new `event.coalesced`. With 2,000 objects that have the handler and ten moves a
  frame, input takes 1.5 ms a frame instead of 12.5 ms (Node, no drawing).

### New

- `useUniform(source)` from `solid-tiga/tsl`: a TSL uniform that follows a signal. A change writes
  one value and asks for a frame, and the material is not compiled again. A value of another type than
  the first is `TIGA_E023`.
- `time` and `deltaTime` from `solid-tiga/tsl`: a shader that moves on its own keeps a
  `frameloop="demand"` canvas drawing while it is on screen, and lets it rest after. They follow the
  frame loop, so `renderTest()` gives the same pixels every run.
- `useStorage(count, type)` and `useCompute(build, options)` from `solid-tiga/tsl`: compute shaders
  that run once or in a frame phase, pause with `running`, and free their buffers and pipelines when
  the component goes. WebGPU only: `TIGA_E024` on `<Canvas fallback="webgl2">`, and `TIGA_E025` for a
  function that returns no compute node.
- [Shaders in TypeScript with TypeGPU](https://github.com/refracts-systems/tiga/blob/main/docs/typegpu.md):
  a recipe for `@typegpu/three` in a material and in compute. It needs no adapter.
- `createInspector()` and tiga-mcp list each `useUniform()` under the materials that use it, inside
  `Fn()` too, with its value and the code it follows (development only).
- `inspector.preview(id, prop, value)` edits the page live: a prop of an object, material, geometry
  or texture (not `args`), or the `"value"` of a uniform. The next change of the signal behind it
  replaces the edit.
- In development, a material that gets a new TSL node frame after frame is reported once in the
  console, with its element, its component and the fix.
- `FrameRequestReason` has two new kinds, `"shader"` and `"compute"`. `watchWastedFrames()` counts
  those frames as moving.

### Fixed

- Errors, warnings, leak reports, the inspector and `tiga-mcp` name your component for an element
  inside `<For>`, `<Repeat>`, `<Switch>`, `<Loading>`, `<Errored>` or `<Reveal>`. They said
  `<mesh> in <For>`.
- A material flag changed after the first draw is drawn: `transparent={opacity() < 1}` for a fade,
  `vertexColors`, `flatShading`, `fog`, `side`, `blending`, `alphaHash`, `alphaToCoverage`,
  `premultipliedAlpha`, `combine`, `normalMapType`, `lights` and `sizeAttenuation`. three builds
  these into the shader, so each change compiles the material once.
- A material's texture or TSL node that comes late is drawn: `map={loaded()}` that starts as `null`
  stayed undrawn until something else compiled the material. Setting one back to `null` works too;
  removing a texture made three throw `Cannot read properties of null (reading 'matrixAutoUpdate')`,
  and a removed node went on being drawn. Each of these compiles the material once. Swapping one
  texture for another still compiles nothing.
- tiga-mcp's `find_objects` no longer fails in a scene with a texture. The inspector and
  `watchLeaks()` name a texture by its class (`DataTexture`), not by the number of its data type.

## 0.2.2 (2026-12-25)

One fix and three 0.188. Nothing to change when upgrading from 0.2.1.

### Fixed

- A TSL node prop set to another node (`colorNode={color(tint())}`) draws the new node. Until now
  the material went on drawing the first one, without an error. Each new node compiles the material
  again; for a value that changes often, keep one `uniform()` and write its `value`.

### Changed

- `three` 0.188 is supported, next to 0.187.

## 0.2.1 (2026-12-22)

One performance fix. Nothing to change when upgrading from 0.2.0.

### Faster

- Drawing many meshes costs less CPU: Tiga no longer keeps geometries and materials in its
  object-to-element map, which slowed three's `render()` by about 5% at 5 000 meshes in Chrome.

### Checked

- `<Canvas fallback="webgl2">`: the props, drag and model demos were checked by hand in Chrome on
  WebGL 2, which 0.2.0 had not done.

## 0.2.0 (2026-12-22)

Everything since 0.1.2, in short; the beta sections of the changelog have the details. The package
code is the same as in 0.2.0-beta.2.
Upgrading: [From 0.1 to 0.2](https://github.com/refracts-systems/tiga/blob/main/docs/migrating-0.2.md).

### Breaking

- `<Canvas>` defaults to `frameloop="demand"`: a still scene stops drawing. A mounted `useFrame`
  keeps it drawing. A three object changed from a timer, a socket or a loader callback needs
  `invalidate()`. `frameloop="always"` is the 0.1 behaviour.
- A `useFrame` that only reads or counts keeps the canvas awake. Pass `autoInvalidate: false`.
- `<Canvas>` wraps its children in `<Loading>`, so a `<Loading>` around it no longer sees the
  scene's files. Use `<Canvas loading={...}>`.

### New

- **Editor:** `<Editor>` and `tiga({ editor: true })`. Click an object, drag it or change a prop in
  your own panel, and the source file changes.
- **Devtools:** `loop.trace()` says why each frame was drawn, `watchWastedFrames()` and
  `watchLeaks()` find idle drawing and lost GPU resources, `createInspector()` gives the scene as
  data, and prop effects have names in the solid-start-devtools dock.
- **tiga-mcp:** `tiga({ mcp: true })` lets a coding agent read the live scene.
- **Scheduler:** `useFrame` takes `name`, `before`, `after`, `running` and `autoInvalidate`;
  `invalidateOn(controls)` asks for a frame on each change.
- **`<T is={Class}>`** builds any three class, typed, without `extend()`.
- **`<Plugins>`** runs a `TigaPlugin` for every element inside it.
- **`<Canvas fallback="webgl2">`** draws with WebGL 2 where there is no WebGPU. It
  has not been checked by hand in a browser for this release; please report what you see.

### Fixed since 0.1.2

- TypeScript accepts `<Canvas>` in a `.tsx` file.
- Setting props is about a third faster: 5000 meshes went from 9.1 to 5.7 ms on one machine. A prop
  value that points back at itself no longer throws.
- A `ref` that reads data still loading no longer locks the page.
- The canvas stays sharp after a browser zoom or a move to another monitor.

## 0.2.0-beta.2 (2026-12-22)

Fixes from testing beta.1 in a fresh app: dev server crashes, `<Canvas>` in TypeScript, wrong
values written by the editor, and a jump after a demand loop rests. Setting props is faster too.
The API stays frozen; the one addition is `PluginNode.list`. The WebGL 2 fallback was not checked
by hand in a browser for this beta; please report what you see. Published under the `next` tag;
`latest` stays on 0.1.

### @solid-tiga/vite

- `editor: true` also marks each element written inside `<For>`, `<Index>`, `<Repeat>` or a
  `.map()` callback (`__tigaList`, read as `node.list` by plugins).
- Fix: an editor write to a file that was renamed, deleted or read only, or of a value JSON turns
  into `null` (`NaN`), ended the dev server. So did a `null` body posted to `/__tiga/mcp`. The
  editor and the MCP client now get an error.
- Fix: the editor wrote small numbers as 0 (`shadow-bias={-0.00004}`). They keep four significant
  digits.
- Fix: the editor wrote a prop that a `{...spread}` sets, where the attribute does nothing. It
  refuses now.
- Fix: `<T<typeof Mesh> is={Mesh}>` broke the dev build with `editor: true`.
- A tiga-mcp call fails as soon as its page closes or reloads, not after a timeout.

### solid-tiga

- Applying a prop is about a third faster (5000 meshes: 9.0 to 5.7 ms). Each write built the text
  of an error that might follow, which also ran `toJSON()` on a geometry or texture given as a
  prop, and threw on a value that points back at itself.
- Fix: after a demand loop rested, the first `useFrame` got the whole rest as its `delta`, so a
  mesh resumed with `running` jumped. That frame now gets at most 1/60 s; `time` still counts the
  rest.
- Fix: `loop.invalidate` passed as an event listener got the event as its frame count, and the
  demand loop never drew again. Anything but a number now means one frame.
- `PluginNode.list`: the list an element is written in, such as `"<For>"`.

### @solid-tiga/web

- Fix: TypeScript refused `<Canvas>` in a `.tsx` file (TS2786), and `import.meta.hot` as the
  `hot` of `<Editor>` or the argument of `connectMcp()`. In a file that holds DOM tags, put
  `/** @jsxImportSource @solidjs/web */` at the top. The declared return type of `Canvas` is now
  Solid's `Element`; what it returns is the same.
- The editor's W, E and R keys did nothing with Caps Lock on or Shift held: they now switch
  modes either way, and a shortcut with Ctrl, Cmd or Alt is left to the browser.
- The editor's gizmo can't be dragged on a locked element (one inside `<For>`, or in a component
  used twice), and `onError` says why once, on select. Before, the drag ran, snapped back when
  you let go, and repeated the message after every drag.
- The editor locks an element written inside a list even while the list holds one item. Before,
  dragging it wrote to the line every item shares.

## 0.2.0-beta.1 (2026-12-18)

Phase 5 devtools (frame attribution, leak check, scene tree and inspector data, `tiga-mcp`), the
scheduler and demand default, `<T is>`, plugins, the editor and the WebGL 2 fallback, then the
hardening from trying the demand default in a real app. The 0.2 API freezes here; bug and
performance fixes only until 0.2.0. Published under the `next` tag; `latest` stays on 0.1.

### Breaking

- `<Canvas>` wraps its children in `<Loading>`, as R3F wraps them in `<Suspense>`; `renderTest()`
  does the same. Before, a model loading in the scene with no `<Loading>` around it deferred the
  mount of the whole app root (Solid's `ASYNC_OUTSIDE_LOADING_BOUNDARY`): the page around the
  canvas, and the canvas element itself, stayed empty until the file landed. A DOM `<Loading>`
  around `<Canvas>` no longer sees the scene's files, so its fallback stops showing: pass
  `<Canvas loading={...}>` for a fallback in the scene, or set a signal from the scene once the
  model lands and show a DOM overlay until then.
- `<Canvas>` defaults to `frameloop="demand"`. A still scene stops drawing. A mounted `useFrame`
  keeps the loop drawing, so `mesh.rotation.y += delta` inside it works as before. Set
  `frameloop="always"` to keep the old behaviour. `renderTest()` still defaults to `"always"`.
- A `useFrame` that only reads or counts (a frame counter, `controls.update()` next to
  `invalidateOn(controls)`) now keeps a demand loop awake. Pass `autoInvalidate: false` to it.

### solid-tiga

- `invalidateOn(target, type = "change")` asks for a frame each time controls (or any three
  event dispatcher) send the event, and stops when the component unmounts. Traces name it
  `invalidate() for OrbitControls change`.
- `invalidate({ source: "socket" })` names the caller in frame traces; `invalidate(n)` still asks
  for n frames.
- `createEvents` takes `onHandled`, called after an input that ran at least one handler.
- A `ref` that reads data still loading (`gltf().scene` from `useLoader`) no longer locks the
  page. Solid made the component again on every read, back to back, so the file never arrived and
  timers never ran. Tiga now runs the ref with no owner and again once the data lands.
  `useThree()` still works in a ref.
- `useFrame` options gain `name`, `after` and `before`, to order callbacks within a phase by
  name instead of by priority numbers. A cycle throws the new `TIGA_E020`.
- `running`: pass a signal or an async memo to pause a callback. A pending value counts as
  paused, and turning it back on wakes a resting demand loop, with no `invalidate()`.
- `autoInvalidate`: `true` by default for `useFrame` outside the `render` phase, `false` for
  `loop.subscribe()`.
- `<T is={Class}>` builds any class without `extend()`: `<T is={OrbitControls} args={[camera,
  canvas]} />`. Props, `args`, events and `ref` take their types from the class. Changing `is`
  rebuilds the object. Errors name it `<T is={OrbitControls}>`.

- `<Plugins use={[...]}>` runs a `TigaPlugin` for every element inside it. A plugin can own props,
  hear when the object is rebuilt, clean up on disposal and ask for a frame with `node.changed()`.
  Plugin props are typed through `TigaPluginProps`. A reserved or doubly claimed prop throws the
  new `TIGA_E021`. Apps without `<Plugins>` pay nothing.
- `useThree().backend` reads `"webgpu"` or `"webgl2"`, so code can skip compute and storage
  buffers on WebGL 2.
- `PluginNode.source` gives where an element is written, when `tiga({ editor: true })` tagged it.
- `loop.trace(listener)` says why each frame ran: the prop Tiga set (`<mesh> position`), the
  node it added or removed, an `invalidate()` and its source (`resize`), or the `useFrame` whose
  `autoInvalidate` asked. It keeps the asks that `invalidate()` coalesces and marks the ones
  made during a frame. Without a listener it costs nothing.
- `watchWastedFrames({ loop, scene, onReport })` finds a demand loop that keeps drawing the same
  picture, such as a `useFrame` that only counts, and names the callback that keeps it awake. A
  `useFrame` that turns a mesh is left alone.
- `watchLeaks({ scene })`, a dev tool, finds geometries, materials and textures that left the scene without
  `dispose()`, such as `<mesh geometry={new BoxGeometry()}>` unmounted, and names what last held
  them: `<mesh> geometry in <Box>`. It skips what Tiga disposes, what `useLoader` keeps,
  `dispose={null}` subtrees and three's constructor defaults, and marks a `<primitive>`'s insides
  as yours. Call `check()` on a timer; pass `memory` to see the renderer's counts next to it.
  `markRetained(value)` tells it a cache of yours holds a resource on purpose;
  `createResourceCache` and `useLoader` mark what they load.
- `createInspector()` gives the scene as JSON, for a devtools panel, a test or a coding agent. Put
  `inspector.plugin` in `<Plugins>`, then `tree()` lists three's scene graph with each mesh's
  geometry, materials and textures, and names the tag, component and source line of every object
  an element built. `inspect(id)` gives an object's props as written and the values three holds
  now. `subscribe()` hears elements come, go and change. Objects no element built, such as a
  `<primitive>`'s insides, are listed without an element.
- `setDevtoolsHook()` and `withDevtools()`: a hook for dev tools that need every canvas from its
  first element. Platforms wrap their scene with `withDevtools()`; while no hook is set it
  returns the scene code as it is.
- Effects and `onCleanup` made in a plugin's `setup` now end when the element is disposed.
  Before, they lived until the creating component was disposed: a held element removed and
  inserted again piled up a set per insert, and one revived after its component was gone kept
  them forever.
- `PluginNode.component` names the component that wrote an element (dev only), and the new
  `change(change, prop)` hook hears every prop set, insert and removal of an element.
- `loop.invalidate(frames, reason)` and `observeRoot(root, listener, trace)` take an optional
  reason, so a platform names its own asks. `observeRootFor(root, loop)` wires both.

### @solid-tiga/vite

- `tiga()` compiles `<T is={Import}>` into a plain tag with one binding per prop, as fast as a
  catalogue tag. A dynamic `is` stays the runtime component.
- On the dev server, `tiga()` names the effects Solid compiles for Tiga elements by what they write
  (`mesh.position, meshStandardMaterial.color`), as Solid's compiler does for DOM elements. The
  solid-start-devtools dock and Solid's diagnostics then show them by name. Builds are unchanged.
- `tiga({ devtools })` mounts the solid-start-devtools dock in the dev page, as SolidStart does:
  by default when the app's `package.json` lists `@solidjs/start-devtools`. `devtools: true` without it throws the
  new `TIGA_E022`.
- `tiga({ mcp: true })` serves tiga-mcp at `/__tiga/mcp` on the dev server: an MCP server a coding
  agent connects to (`claude mcp add --transport http tiga <url>`) to read the scene an open page
  draws. Tools: `scene_tree`, `find_objects`, `inspect_object`, `frame_trace`, `leaks`,
  `renderer_stats`, `list_pages`. It relays each call to the page over Vite's HMR channel,
  needs no dependency, and refuses requests from other sites' pages.
- `tiga({ editor: true })` tags each Tiga element with where it is written, on the dev server only,
  and writes changes from `<Editor>` back into the file. Only literal values are rewritten:
  numbers, strings, booleans (a bare `castShadow` too) and lists of numbers. A string that a JSX
  attribute can't hold as is (a quote, a backslash, a newline, an `&`) goes in braces. Writes to
  one file run one after another. The editor adds a missing `position`, `rotation` or `scale`,
  never another prop, and never writes `args`, `ref`, `key`, `attach`, `dispose` or a handler.

### @solid-tiga/web

- `<Canvas>` wraps its children in `<Loading>`, as R3F wraps them in `<Suspense>`, with a `loading`
  prop for the fallback. Before, a model loading in the scene deferred the mount of the whole app
  root: the page around the canvas, and the canvas element itself, stayed empty until the file
  landed (Solid's `ASYNC_OUTSIDE_LOADING_BOUNDARY`).
- tiga-mcp's `frame_trace` counts frames drawn while the canvas was in `frameloop="always"`
  apart from frames nobody asked for, so a canvas that switched to demand mid-trace reads right.
  The editor's frames are named `invalidate() for editor`.
- A pointer handler that ran asks for a frame, so `event.object.rotation.y += 0.5` in `onClick`
  shows up in a demand canvas without `invalidate()`. Traces name it `invalidate() for event
  handler`. `renderTest()` does the same.
- The canvas follows device pixel ratio changes (browser zoom, a move to another monitor): the
  `dpr` prop is clamped again and the canvas redraws sharp. `watchDeviceDpr(listener)` exposes
  the watcher.

- `@solid-tiga/web/mcp`: the page side of tiga-mcp. `connectMcp(import.meta.hot)` answers the
  dev server's tool calls; `tiga({ mcp: true })` loads it for you. `<Canvas>` wraps its scene
  with `withDevtools()`, which costs nothing while no devtools hook is set.

- `<Canvas fallback="webgl2">` draws with three's WebGL 2 backend when the browser has no WebGPU
  (no `navigator.gpu`, or no adapter) instead of throwing `TIGA_E009`. Opt-in: without it,
  `<Canvas>` is WebGPU only as before. A WebGL start goes through the same GPU reset guard.
  `onCreated` gets `backend`.

- `<Editor>` from `@solid-tiga/web/editor`: click an object, drag it with three's
  `TransformControls` (W, E, R for move, rotate, scale), and the new `position`, `rotation` or
  `scale` lands in your source file. The page doesn't remount after a write. Ctrl+Z undoes the
  last write. A write that can't happen puts the object back.
- `<Editor onSelect>` gives the selected element and its tagged parts (material, geometry), each
  with `read()` (the literal props the file holds), `preview(prop, value)` and
  `commit(prop, value)`, so your own panel can edit a color or a roughness and write it to the
  file. `onChange` reports every value the editor shows, undo included. `target.locked` says up
  front when an element can't be written, such as one inside `<For>`.
- A resize callback that reports the same size and pixel ratio no longer asks for a frame. A trace
  names a resize with the old and new size (`resize 812x507@1.25 → 812x523@1.25`), which is how
  a canvas that grew and shrank with a text panel beside it showed up.

## 0.1.2 (2026-12-17)

### solid-tiga

- `render()` under an owner (`<Canvas>` in its body, `createPortal`) no longer flushes Solid's
  queue there. That flush ran effects queued anywhere in the app with the component as their
  scope, so an effect callback that wrote a signal threw `REACTIVE_WRITE_IN_OWNED_SCOPE` and
  halted Solid. The solid-start-devtools dock hit it when a portal mounted. At the top level
  `render()` still mounts at once.

## 0.1.1 (2026-12-10)

A docs release: the packages' code is unchanged from 0.1.0.

### solid-tiga

- The agent skill shipped in the package (`skills/solid-tiga/SKILL.md`) now links to
  [tiga.rickyraz.com](https://tiga.rickyraz.com) and GitHub. It used to point at repo paths
  such as `docs/errors.md`, which do not exist inside `node_modules`. It also covers
  `<Canvas onPointerMissed>`, and its "Three rules" heading now matches its four rules.

### All packages

- New READMEs, which npm shows on each package page. `@solid-tiga/web` no longer calls itself
  alpha, the install lines list every peer, `solid-tiga` leads with a `<Canvas>` example, and
  the links go to the docs site.

### Docs and site

- [llms.txt](https://tiga.rickyraz.com/llms.txt) gains a setup section (install line, Vite
  config, a minimal `<Canvas>` app). Its facts are grouped by topic, and the
  `since 0.0.1-alpha` markers are gone.
- The architecture page is rewritten for readers, without the open questions.
- The site has a social card and Open Graph tags. Hashed assets are cached for a year, so
  moving between docs pages no longer flashes the fallback font, and docs pages crossfade.

## 0.1.0 (2026-12-09)

The first stable release, on npm's `latest` tag. It replaces the empty 0.0.0 placeholder,
so `npm install solid-tiga` needs no tag. The 0.1 API is the one frozen in 0.1.0-beta.1.
0.1.x releases fix bugs and performance only. The docs live at
[tiga.rickyraz.com](https://tiga.rickyraz.com), next to a live multiplayer world built
with Tiga.

### @solid-tiga/vite

- Fix: a DOM `<select value={x()}>` broke the build with `"setProperty" is not exported by
  solid-tiga`. `@solidjs/compiler` (2.0.3 and 2.0.4) imports that DOM helper from the top-level
  `moduleName` under `generate: "dynamic"`; `tiga()` now moves the import to `@solidjs/web`.
  `tigaSolidOptions()` alone cannot fix it, so a hand-wired `@solidjs/vite-plugin` still hits it
  until the compiler is fixed.

### Repo

- Releases publish from CI: pushing a tag such as `v0.1.0-beta.2` runs
  `.github/workflows/release.yml`, which checks the tag against every package version, runs
  the CI checks, publishes to npm with trusted publishing and provenance (no token), and creates
  the GitHub release from this file. See `docs/releasing.md`.
- Benchmarks: Tiga and R3F on the same WebGPU backend (`r3f.html?backend=webgpu`), production
  preview scripts, CPU time per frame, and a Dawn frame split that draws the whole grid.
- `site/`: the docs site for tiga.rickyraz.com. The docs pages are built from `docs/*.md`, the
  package READMEs and this file, so the repo stays the one source; the landing page and
  `examples/demos` (at `/demos/`) ship with them. Deployed with `cf` from a local machine.
- The site's live block world: multiplayer through four `WorldRoom` Durable Objects that keep
  the edits in a Loro document, with hard limits on rooms, players, message rates, storage
  writes and session length (`site/README.md`).
- The world draws with virtualized geometry on WebGPU:
  - a cluster DAG built in Web Workers with meshoptimizer, streamed through a Promise pipeline
    with priorities, cancellation and a byte budget;
  - a GPU arena, compute culling with a one-pixel LOD cut, and indirect draws;
  - a visibility buffer, and two-phase Hi-Z occlusion.
- Benchmark scenarios on the landing page, each with a JSON report: Cold Join, Burst Edit,
  Flight + Stream, Steady State, Reconnect, and Tiga Stress (Tiga JSX against plain three.js).
  `GET /api/stats` returns each room's numbers.
- Install lines in the READMEs, `llms.txt` and the landing page drop the `@next` tag.

## 0.1.0-beta.1 (2026-12-08)

Phase 3 measurement: Dawn scale / raycast / instancing benches, Tiga vs R3F Vite compare app,
browser GPU and touch pages, and the first published table in
[`benchmarks/results/SUMMARY.md`](benchmarks/results/SUMMARY.md). The 0.1 API freezes here;
bug and performance fixes only unless a benchmark forces a break. Still published under the
`next` tag.

### solid-tiga

- Coalesce root `onChange` / `invalidate` so many prop updates in one Solid flush notify once.
- Skip `TIGA_E008` `toArray` / unknown-color checks when `NODE_ENV === "production"`.
- `clearChangeBatch()` at frame and event boundaries (loop + events).
- Skill / architecture: mass updates are one `InstancedMesh` + `useFrame` + `<primitive>`;
  drei-shaped `<Instances>` helpers stay Phase 7 (not 0.1 core). `TIGA_E019` reserved unused.

### @solid-tiga/*

- Lockstep version bump to beta with `solid-tiga`.

### benchmarks

- `pnpm test:bench` runs Node + Dawn harnesses under `benchmarks/{scale,raycast,instancing}/`.
- Instancing table compares N meshes vs raw `InstancedMesh` via `<primitive>`.
- `benchmarks/r3f/` dual app (Tiga + R3F) and `benchmarks/browser/` for manual GPU / touch rows.

## 0.0.1-alpha.4 (2026-12-08)

R3F parity: `<Canvas>` options, `useThree()` state, pierced props, `dispose={null}`, `useGraph`,
`useLoader` arrays/preload, `createPortal`, and the port exit check. Published to npm under the
`next` tag.

### solid-tiga

- `createPortal(children, container)`: mount Tiga JSX into another Object3D or Scene (call in a
  component body; non-Scene containers get an injected Scene). Keeps `useThree` / `useFrame` from
  the enclosing canvas with `scene` set to the portal scene. Parenting only; FBO / HUD multi-pass
  is Phase 7.
- `dispose={null}`: skip automatic disposal for that element and its shadow subtree (R3F / gltfjsx).
- `useGraph(object | (() => Object3D))`: accessor `{ nodes, materials }` by name; async scene inputs
  hold the previous graph until a new scene commits. Also `buildGraph()`.
- `useLoader` accepts an array of URLs (`() => Loaded[]`), holds the previous list while refetching,
  and gains `useLoader.preload` / `useLoader.clear` for cache warming.
- Pierced props: `position-x`, `material-color` and other dashed paths resolve like R3F, each as its
  own Solid binding (an async memo holds only that leaf). Typed at depth 2 on element props. A path
  that does not exist throws `TIGA_E018`.
- `useThree()` gains R3F's state: `size()` and `viewport()` (accessors, so `const { size } = useThree()`
  keeps tracking), `pointer` (a Vector2 in normalized device coordinates, written in place),
  `clock` (the loop's time, deterministic under `renderTest()`; three's Clock is deprecated) and
  `setDpr()`. Platforms build it with `createTigaState()`; also `getCurrentViewport()` and
  `calculateDpr()`.
- `applyProps(object, props)` sets props on an object you hold, the way JSX does.
- Fix: an object whose `dispose()` throws (three's OrbitControls when never connected) no longer
  stops the rest of a removed subtree from being disposed. The failure is reported once as
  `TIGA_E017` in the console.
- `createEvents({ pointer })` writes the pointer into a Vector2 you pass.
- R3F's other events: `onDoubleClick` and `onContextMenu` (only on objects under the last pointer
  down, as in R3F), `onWheel` (`event.deltaX`, `event.deltaY`), `onPointerCancel` and
  `onLostPointerCapture`. Events gain `nativeEvent`, `delta` (pixels from the last down, for click,
  double click and context menu), `button`, `shiftKey`, `ctrlKey`, `altKey`, `metaKey`, `camera`
  and `unprojectedPoint`.
- Fix: only the main button clicks. A right click no longer fires `onClick` (and with it
  `onPointerMissed`); it makes a context menu, as in the DOM.
- Pointer capture: `event.target.setPointerCapture(event.pointerId)` sends that pointer's events to
  the object even when the ray misses it, and keeps its hover, until it releases or the pointer
  goes up or is cancelled. `TigaPointerInput` gains `wheel`, `dblclick` and `contextmenu` types,
  and `PlatformAdapter` optional `capturePointer()` and `releasePointer()`.
- Handlers that call a Solid 2 `action` with a `createOptimistic` guess show the guess at once,
  also in demand mode, and the revert of a failed action asks for a frame. Reading a loading memo
  in a handler gives its last value.

### @solid-tiga/web

- The web adapter forwards `wheel` (passive, as in R3F), `dblclick` and `contextmenu` (not passive,
  so `nativeEvent.preventDefault()` hides the browser menu), passes the DOM event as
  `nativeEvent`, and captures the pointer on the canvas so a drag keeps going outside it.
- A reload in a canvas's first two seconds no longer counts as a GPU reset (TIGA_E015 on the next
  load) when its frames were still running: `startCanvas()` forgets the start on `pagehide`, and
  takes `onPageHide` for other platforms and tests.
- Fix: `background` shows the colour you pass. WebGPU tone maps everything it draws, a cleared
  `scene.background` too, so with the ACES default `#14161c` came out near black, and each
  reload flashed from the CSS colour to that. `<Canvas>` now sets the canvas's CSS background
  and clears transparent, as R3F's WebGL clear shows the colour as given; `scene.background` is
  left to `<color attach="background">`. An opaque renderer (`gl={{ alpha: false }}`) still
  gets `scene.background`. `backgroundStyle()` gives the CSS colour.
- A hidden tab no longer guards its start: Vite reloads background tabs too, their frames never
  run, and their start record used to block every other tab with TIGA_E015. A canvas hidden
  before its start settles gives the record up and guards again when shown. `startCanvas()` takes
  `visibility` for other platforms and tests.
- Fix: resetting the `<Errored>` around a failed `<Canvas>` (the demos' "Try anyway") starts the
  canvas again; before, it threw the same error again.
- TIGA_E015 says the age in seconds under a minute, and an adapter Chrome leaves unnamed reads
  "(unnamed by the browser)".
- In demand mode the reset guard's frames in the first two seconds only redraw: they no longer
  run `useFrame`, so a still scene runs no callbacks after it loads.
- `<Canvas>` takes R3F's options: `camera` as props or an instance, `orthographic`, `dpr` (default
  `[1, 2]`), `shadows` (`true`, `"basic"`, `"percentage"`, `"soft"`, `"variance"` or shadowMap
  fields; WebGPU has no PCF soft, so `true` and `"soft"` use PCF), `flat`, `linear` and `gl`
  (renderer parameters and properties, or a factory that may be async and may call `init()`).
- Every `<Canvas>` prop is reactive and may come from an async memo: the old value holds until it
  resolves. Changing `shadows` recompiles the scene's materials, a new `camera` or `orthographic`
  swaps the camera, and `gl` properties follow. Constructor parameters and the `gl` factory apply
  when the renderer is built.
- `createCanvasSettings()` and `applyShadows()` hold that logic without a DOM.
- Breaking: the default camera is R3F's (fov 75, near 0.1, far 1000, z = 5), and tone mapping is
  ACES filmic unless `flat`, so colours change. `linear` sets only the renderer's output colour
  space, never three's global ColorManagement.
- Breaking: an orthographic camera's frustum follows the canvas size in pixels, as in R3F; set
  `camera.manual = true` to keep your own. A perspective camera with `manual` keeps its aspect.
- The adapter and the renderer ask for `powerPreference: "high-performance"`.
- `startCanvas()` takes `state`, `powerPreference`, and a `createRenderer(defaults)` that may
  return a promise.

### Repo

- R3F parity exit check: `packages/test/test/r3f-parity-exit-check.test.tsx` (shadows, glTF,
  `useGraph`, orbit, hover/click, `createPortal`) and `docs/r3f-port.md` listing every R3F line
  that had to change. Skill and `llms.txt` R3F tables shrink to intentional differences. Demo
  `createPortal` swaps a torus between two pedestals.
- Demo "Drag, wheel & actions": drag with pointer capture, wheel to scale, double click to reset,
  right click to lock, and a color saved through an action with an optimistic guess that reverts
  when the fake server refuses. It joins the demand fuzz test.
- Demo "Canvas & useThree": shadows, `flat`, `dpr`, and a readout of size, viewport, dpr, pointer
  and clock, plus shadows, a shadow-radius slider and sensor bars from `createDeferred` (fake fetches). The demos' canvas has `shadows` on and its light casts them.
- Roadmap: release stages (alpha until Phase 2.5 ends, beta for Phase 3, rc for the 0.1 release
  items) with estimates.

## 0.0.1-alpha.3 (2026-12-07)

Phase 2 is done: loaders with retry, demand mode, a GPU reset guard, the exit check, and an agent
skill for code coming from React Three Fiber. Published to npm under the `next` tag.

### Agent skill

- `solid-tiga` ships `skills/solid-tiga/SKILL.md`: what each prop does inside the renderer, a
  React Three Fiber to Tiga table, and the habits that break here (`useFrame` state, refs after an
  `args` rebuild, pierced props, demand mode). `skill.test.tsx` checks its tags, error codes, paths
  and two of its claims.

### Demand mode

- `<Canvas frameloop="demand">` draws only when something changed: a prop applied with a new value,
  a node added or removed, a resize, or the background. A still scene runs no frames and costs no
  GPU time. The graph asks for frames, so a signal written in `useFrame` keeps the loop going for
  as long as its value changes, with no `invalidate()` call. Change a three object directly (an
  OrbitControls camera, `mesh.rotation.y += delta`) and call `useThree().invalidate()`. The
  default stays `"always"`.
- The frame loop gains `mode`, `invalidate(frames?)`, `pending` and `onInvalidate()`;
  `createFrameLoop({ mode })`. `TigaState` gains `invalidate()`, and `observeRoot(root, listener)`
  reports changes under a `rootOf()` root.
- A start keeps drawing every frame until it settles (two seconds), so the GPU reset guard does not
  take a still scene for an unfinished start.
- A prop set again to an equal value (a new `[1, 0, 0]` for the same position) is skipped, so an
  effect that reads several signals no longer re-applies the props that did not change.
- Breaking: `FrameLoopMode` is `"always" | "demand"`; `"never"` was typed but never ran.
- `renderTest({ frameloop: "demand" })`: `advance()` skips frames nobody asked for and returns the
  number it ran.
- Demo "Demand mode": a frame counter that stops when the scene is still, a spin that keeps it
  running, and a switch between `demand` and `always`. The shared orbit controls call
  `invalidate()` on "change".

### Phase 2 exit check

- `packages/test/test/exit-check.test.tsx`: a glTF model loaded with `useLoader`, `extend(OrbitControls)`,
  click-to-select read back from pixels, a drag that does not click, a quarter orbit that puts an
  arm under the pointer, and a click on empty space that clears the selection.

### @solid-tiga/test

- `renderTest()` provides `ProgressEvent` in Node, so three's loaders and `useLoader()` work in it.

### solid-tiga

- `useLoader(Loader, url, { extend, retries, delay })` loads a file with any three loader class.
  The result is pending for `<Loading>`, shared per URL and loader, and disposed with its last user,
  geometries, materials and textures of a glTF included. Failures retry twice with backoff (HTTP 4xx
  is not retried), then throw `TIGA_E016`. Also `loadWithRetry()` and `disposeLoaded()` from
  `solid-tiga/resource`.
- Fix: a node that Solid inserted again after Tiga had disposed it (an `<Errored>` reset showing a
  `<Loading>` boundary's last content) lost its pointer events, and a mesh lost its geometry and
  material links. Disposal now keeps the subtree whole and a re-insert revives it.

### @solid-tiga/web

- GPU reset guard: when the device is lost by the driver (any reason but `destroyed`), or a start
  never got through its first two seconds of frames because the page died, `<Canvas>` records the
  adapter in localStorage. For an hour it then throws `TIGA_E015` on that adapter instead of
  handing the driver the same work, so a reload or a hot update does not hang the GPU again.
  `clearGpuResets()` forgets the record; `startCanvas()` takes `resetLog` and `now`.
- `TIGA_E009` and `TIGA_E010` name the adapter, such as `amd gcn-5`.

### Repo

- The demos show "Try anyway" on `TIGA_E015`.
- Demo "glTF model": `useLoader(GLTFLoader)`, click a part to select it, orbit controls, and a
  missing file for `TIGA_E016`. `scripts/make-robot.ts` writes its model.
- Troubleshooting: why the start-up checks pass on a GPU whose driver hangs, and how to move the
  Claude desktop app (or any app that embeds a browser) to the discrete GPU.

## 0.0.1-alpha.2 (2026-12-05)

Phase 2 continues: classes and objects from outside the catalogue, and pointer events. Published
to npm under the `next` tag.

### solid-tiga

- `extend({ OrbitControls })` registers classes outside the catalogue under a lower-case tag
  (`<orbitControls>`); `ExtendedElements` and the `TigaElements` interface type them.
- `<primitive object={...}>` shows an object Tiga did not build, such as a loaded glTF scene. A new
  `object` moves props and children to it; `undefined` shows nothing yet; Tiga never disposes it.
- `attach` takes paths (`material.map`, `material-0`) and functions `(parent, self) => cleanup`.
- Objects that are not Object3D and have nowhere to attach (controls, helpers) no longer throw
  `TIGA_E002`; Tiga holds and disposes them.
- New errors: `TIGA_E012` (attach path), `TIGA_E013` (primitive object), `TIGA_E014` (extend
  value). `TIGA_E001` names the `extend()` call when no catalogue tag is close.
- Pointer events: `onClick`, `onPointerDown/Up/Move/Over/Out/Enter/Leave` and `onPointerMissed`
  on Object3D elements and `<primitive>`. `createEvents()` raycasts only objects with handlers,
  delivers in R3F order with `stopPropagation()`, and needs a click to move less than 6 px.
  `TigaPointerInput` gains a `"leave"` type.

### @solid-tiga/web

- `<Canvas>` sends pointer input to the scene and takes `onPointerMissed`; the adapter reports
  `pointerleave`.

### @solid-tiga/test

- `renderTest()` gains `click(x, y)`, `pointer(type, x, y)` and `missed`.

### Repo

- Demo "Extend & primitive": OrbitControls and CanvasTexture through `extend()`, models built in
  plain three in `<primitive>`, a label texture at `attach="material.map"` and a beacon placed by an
  attach function.
- Demo "Pointer events": hover, click to select and click away to clear, on nine boxes with orbit
  controls.

## 0.0.1-alpha.1 (2026-12-05)

Phase 2 begins: a canvas and a frame loop. Published to npm under the `next` tag; `latest` stays
on the 0.0.0 placeholder.

### solid-tiga

- Frame loop: `createFrameLoop()` runs `input`, `fixed` (0..5 steps of 1/60 s), `update`, `late` and
  `render` each frame, with a `flush()` after every phase and fixed step.
- `useFrame(callback, phase | { phase, priority })` and `useThree()`; `TIGA_E011` when either is
  called outside `<Canvas>` or `renderTest()`.

### @solid-tiga/test

- `renderTest()` provides the frame loop: `t.advance(frames, stepMs)` runs it on a fixed clock,
  `t.loop` is the loop.

### @solid-tiga/web

- `<Canvas>`: a WebGPU canvas whose children are Tiga JSX. It creates the renderer, scene, camera
  and frame loop, and throws `TIGA_E009` (no WebGPU, or three fell back to WebGL) and `TIGA_E010`
  (device lost) to the nearest `<Errored>`. `startCanvas()` is the same logic without the DOM.

### Repo

- The demos run on `<Canvas>`; the props demo spins with `useFrame`.
- A stack diagram in the README, a Phase 2 checklist in the roadmap, and docs for agents on
  `ref` (it gets Tiga's node: the three object is `node.object`).

## 0.0.1-alpha.0 (2026-12-03)

The first release with code in it: Phase 1 of the [roadmap](docs/roadmap.md). Published to npm
under the `next` tag; `latest` stays on the 0.0.0 placeholder.

### solid-tiga

- A three.js renderer on `@solidjs/universal`. JSX tags come from a catalogue that also types
  them. Props are applied straight to three objects: `set()` for vectors, eulers and colors
  (one number sets every axis), `args` for constructor arguments, `attach` for the parent
  property.
- Disposal follows ownership: Tiga disposes what it created one microtask after removal, so a
  node moved in the same tick survives.
- `solid-tiga/resource`: `createResourceCache` shares one load per key and disposes the value
  after the last reference goes. `useResource` holds a reference for as long as its owner lives.
- Coded errors `TIGA_E001`–`TIGA_E008`, each with a fix and a docs section. A misspelt tag names
  the nearest one (`Did you mean <boxGeometry>?`, also on `error.hint`). `TIGA_E008` throws for
  prop values three would draw wrong without an error.
- `PlatformAdapter` and frame phase types.

### @solid-tiga/web

- `createWebAdapter(canvas)`: WebGPU surface, resize, pointer input, frame scheduling, asset
  loading.

### @solid-tiga/test

- `renderTest()` draws a scene headless on Dawn and reads back pixels, GPU memory counters and a
  scene snapshot.
- `createTestAdapter()` for tests that drive the adapter by hand.

### @solid-tiga/vite

- `tiga()` compiles DOM and Tiga JSX in one file (`generate: "dynamic"`). It has `tigaTags`,
  `domTags` and `dom: false` options. Client builds only: `ssr` and `start` throw `TIGA_E006`.

### Repo

- Five demos in `examples/demos`, `llms.txt` for agents, and a Phase 1 exit check that fixes the
  planted error from its message alone.

Not yet: `<Canvas>`, frame loop, `useFrame`, events and loaders (Phase 2).
