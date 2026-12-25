# Architecture

<!-- Maintainers: this page is the in-repo summary of the roadmap and spec. When it disagrees with
the code, fix it in the same change. -->

This page explains how Tiga works inside: what each package does, how JSX turns into three.js
objects, and why the frame loop and disposal behave the way they do. You don't need it to use
Tiga. Read it when you want to know why something happens, or before you send a big pull request.

## Goal

React Three Fiber gives React a JSX scene graph, frame hooks, pointer events and loaders. Tiga
brings the same things to Solid 2, adds a few habits from game engines (frame phases, an inspector,
node materials), and uses WebGPU from the first release.

Tiga copies R3F's API where it can. It does not copy R3F's runtime: Solid has no virtual DOM, so
Tiga has no reconciler either.

## Layers

Tiga grows in layers. 0.1.0 ships the first two.

| Layer | Name           | What it is                                                                           | Package                                                     |
| ----- | -------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| L0    | Renderer       | `@solidjs/universal` renderer over real three objects: props, args, attach, disposal | `solid-tiga`                                                |
| L1    | Runtime        | `<Canvas>`, frame loop, events, resources, platform adapters                         | `solid-tiga`, `@solid-tiga/web`, `@solid-tiga/nativescript` |
| L2    | Devtools       | scene tree, inspector, profiler, why-it-rendered, leak check, `tiga-mcp`             | data and `tiga-mcp` done; the dock panel waits              |
| L3    | Node materials | TSL shaders driven by signals: `useUniform()`, `time`, `useCompute()`                | started: `solid-tiga/tsl`                                   |
| L4    | Ecosystem      | helpers, physics, post, `@solid-tiga/tanstack`                                       | planned                                                     |
| L5    | Editor         | a scene editor built from the devtools panels                                        | long term                                                   |

## Packages

The packages split the same way Solid 2 does. `solid-js` is the core, and `@solidjs/web` and
`@solidjs/universal` are separate packages that list `solid-js` as a peer.

| Package                    | Holds                                                                 | Peers                                                        | Solid 2 counterpart    |
| -------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------- |
| `solid-tiga`               | renderer, catalogue, JSX types, errors, frame loop, events, resources | `solid-js`, `@solidjs/universal`, `three`                    | `solid-js`             |
| `@solid-tiga/web`          | browser adapter and its `<Canvas>`                                    | `solid-tiga`                                                 | `@solidjs/web`         |
| `@solid-tiga/nativescript` | NativeScript adapter and its `<Canvas>`                               | `solid-tiga`, `@nativescript/core`, `@nativescript/canvas`   | none                   |
| `@solid-tiga/test`         | headless adapter, `renderTest`                                        | `solid-tiga`                                                 | none                   |
| `@solid-tiga/vite`         | Vite plugin: DOM and Tiga JSX in one file                             | `solid-tiga`, `@solidjs/vite-plugin`, `@solidjs/web`, `vite` | `@solidjs/vite-plugin` |

An app installs `solid-tiga` plus one platform package. `solid-tiga` never imports platform code,
and oxlint fails the build if it does. All packages release together at one version.

## Renderer (L0)

Solid 2 ships a universal renderer: you tell it how to create, update and insert nodes, and Solid's
signals drive them. Tiga's renderer is that, pointed at three.js. Here is what it does with your
JSX.

- **Tags come from a catalogue.** `packages/tiga/src/catalogue.ts` lists the classes Tiga can
  build, and the JSX types are generated from it. If a tag type-checks, the renderer can build it.
- **Solid sees a shadow tree.** Solid holds an `Instance` for each node, not the three object.
  Materials and geometries never appear in `Object3D.children`, yet Solid still needs a parent and
  a next sibling for every node, so the Instances form their own tree.
- **Props.** If a value has `set()` (Vector3, Euler, Color), Tiga calls `set(...value)`. Anything
  else is assigned. Dashed names reach inside, as in R3F: `position-x`, `material-color`. Solid's
  compiler gives each JSX template one effect for all its reactive props. When a write re-runs
  it, Tiga skips every prop whose value is unchanged (`setProperty`), so changing `position-x`
  touches only that number in three.
- **Material textures, nodes and flags.** three compiles a material for the textures, TSL nodes and
  flags it has, and looks again only after `needsUpdate`. Tiga sets it when a texture comes or goes,
  when a node is replaced, comes or goes, and when a flag that is part of the shader changes
  (`transparent`, `side`, `vertexColors` and others: `shaderFlags` in `renderer.ts`). Swapping one
  texture for another compiles nothing. A material you change yourself still needs `needsUpdate`.
- **Args.** `args` are constructor arguments. Change them and Tiga builds a new object in place,
  then moves the props and children over. Solid gives `createElement` only literal props, so
  `@solid-tiga/vite` wraps `args` that read something (`args={[three.camera]}`) in a function, and
  the renderer reads it before it builds the object (`live-args.ts`, `constructLive`). Other
  compiler setups, and elements with a `{...spread}`, build the class without arguments first.
- **Attach.** `attach` names the parent property to set, or a path into it (`material.map`,
  `material-0`). It can also be a function that attaches by hand and returns a cleanup. Materials,
  geometries and textures attach to `material`, `geometry` and `map` by default. Other non-Object3D
  objects, such as controls and helpers, stay in the shadow tree and get disposed with it.
- **Your own classes.** `extend({ Name })` adds a class at runtime under the tag `name`. Add it to
  the `TigaElements` interface to get types. `<primitive object>` shows an object you built
  yourself. Pass a new `object` and Tiga moves props and children to it. Tiga never disposes it.
- **Many objects at once.** Solid binds one prop per element, which is right for individual
  objects but wasteful for ten thousand. In 0.1, use one `InstancedMesh`, write its matrices in a
  single `useFrame`, and show it with `<primitive>`. Declarative `<Instances>` helpers come later,
  in the ecosystem phase.
- **Refs.** Solid runs a ref callback while it makes the element, before async data in the same
  component may have landed. A read of that data in the ref would throw NotReady into the scope
  that is making the component: Solid makes the component again, the new ref throws again, and the
  loop never yields, so fetches and timers never run. Tiga's `ref` runs the callback with no owner,
  so the read is not linked to that scope, and on NotReady runs it again in `onSettled`. `useThree()`
  still finds the Canvas in a ref through a fallback (`runDetached` in `detached.ts`). Refs passed
  through a spread (`{...props}`) are applied later by Solid and do not need this.
- **Order.** Tiga inserts an Object3D child before its next Object3D sibling, so the order in your
  JSX is the order in the scene.
- **Disposal.** When a node leaves the tree, Tiga waits one microtask. If nothing put the node back,
  Tiga disposes every object in that subtree that it built itself. Set `dispose={null}` to keep a
  node and its subtree, for example resources shared from a glTF file. `<primitive>` objects are
  never disposed.
- **Shared resources.** `solid-tiga/resource` keeps values that many nodes use. A cache made by
  `createResourceCache` counts references per key and disposes a value one microtask after the
  count reaches zero, so a remount in the same tick keeps it. `useResource(cache, key)` holds a
  reference for as long as the current owner lives, and swaps it only after the new value arrives.
  `useLoader(Loader, url | url[])` is one such cache per loader class, keyed by URL, and
  `useLoader.preload` and `.clear` warm it up and let it go. `useGraph` indexes a scene's named
  nodes and materials. The cache itself imports neither Solid nor three.

## Platform adapters (L1)

Everything that depends on the platform sits behind a `PlatformAdapter`
(`packages/tiga/src/platform.ts`). It provides five things, listed below. In `@solid-tiga/web`,
`startCanvas()` starts the renderer, handles resizing and runs the frame loop, and reaches the
platform only through the adapter. That is why tests can run the same code with the test adapter.
`<Canvas>` wraps it in a `<canvas>` element.

| Adapter provides | `@solid-tiga/web`                    | `@solid-tiga/nativescript`                  | `@solid-tiga/test`   |
| ---------------- | ------------------------------------ | ------------------------------------------- | -------------------- |
| surface, context | `<canvas>` + `getContext("webgpu")`  | `@nativescript/canvas` view, WebGPU context | none yet (TIGA_E005) |
| size and DPR     | `ResizeObserver`, `devicePixelRatio` | layout events, screen scale                 | `resize()`           |
| pointer input    | DOM pointer events                   | touch events, one `pointerId` per finger    | `pointer()`          |
| frame scheduling | `requestAnimationFrame`              | the canvas view's frame callback            | `advance()`          |
| asset I/O        | `fetch`, `createImageBitmap`         | NativeScript file and HTTP APIs             | stub in the test     |

## Pointer events (L1)

The adapter reports pointer input in surface pixels. `createEvents()` in `solid-tiga` turns that
into calls to your handlers. `<Canvas>` and `renderTest()` each create one per scene.

- **Only objects with handlers get raycast.** Tiga keeps `onClick` and the other event props on the
  Instance, and remembers which Instances have one. When input arrives, it raycasts those objects
  and their descendants on the CPU, and nothing else.
- **Hits bubble up three's tree.** From each hit, Tiga walks up `Object3D.parent` to the scene. A
  mesh deep inside a `<primitive>` model therefore still reaches the primitive's handler.
- **Same order as R3F.** The nearest hit goes first, then its ancestors with handlers, then the hits
  behind it. Each handler runs once per event, and `stopPropagation()` stops the rest. On hover,
  the stop lasts until the pointer leaves the object that called it.
- **Clicks.** A click is a press and a release on the same object, with less than 6 px of movement
  between them. Dragging orbit controls doesn't select anything. A click that hits nothing fires
  `onPointerMissed`.
- **Flush.** Tiga calls `flush()` before and after each input, just as it does between frame phases.
- **One move per frame.** `<Canvas>` holds moves until its next frame and delivers the last one of
  each pointer before the `input` phase, so 100 moves cost one raycast. Any other input delivers the
  waiting moves first, and a move with other buttons held never replaces one before it. Moves alone
  draw nothing: a demand canvas draws only if a handler ran. `event.coalesced` has every move since
  the last one delivered. `createEvents()` does this when its platform passes `onMoveWaiting` and
  calls `deliverMoves()`; `renderTest()` doesn't, so a test sees each move at once.

## Plugins (L1)

A plugin runs for every element inside `<Plugins use={[...]}>`. Physics, selection outlines and
editor tooling fit here: code that wants a say on every object without a wrapper component around
each one.

```tsx
const physics: TigaPlugin = {
  name: "physics",
  props: ["rigidBody", "mass"],
  setup(node) {
    const body = world.add(node.object)
    return {
      prop: (name, value) => body.set(name, value),
      object: (next) => body.rebind(next),
      cleanup: () => world.remove(body),
    }
  },
}
```

- **Scope is a component.** In Solid, a hook in a component body can't put context around that
  component's own children, so Threlte's `injectPlugin` becomes a provider. Nested `<Plugins>` add
  to the outer ones.
- **Read once, at creation.** `createElement` reads the scope and keeps it on the Instance, so a
  literal prop such as `<mesh rigidBody="dynamic">`, applied before the node has a parent, still
  reaches its plugin.
- **Free without plugins.** The renderer counts mounted `<Plugins>`. At 0 it skips every plugin
  check: mounting 2000 meshes and updating their props cost the same as before plugins existed.
  One plugin adds about 2 µs per element at mount.
- **Props a plugin owns** never reach the three object, and never replay onto a new one when
  `args` change. Each prop has one owner in a scope. Claiming a reserved prop (`args`, `attach`,
  `dispose`, `ref`, `children`, `object`, event handlers) or a prop another plugin owns throws
  `TIGA_E021`.
- **Lifecycle follows the renderer.** `setup` runs once per element, before its props, under the
  component that created it, outside any effect. `object` fires when `args` rebuild the object or a
  `<primitive>` gets a new one. `change` hears every prop set, insert and removal. `cleanup` runs with disposal, a microtask after removal. A held node
  inserted again runs `setup` anew and gets its plugin props again. Each `setup` runs in a root of
  its own under that component, disposed with the element: effects and `onCleanup` made in it
  end there, so re-inserting a node never piles them up, and a node revived after its component
  was disposed (an `<Errored>` reset showing old content) still has them ended. If the component
  is disposed while the element stays mounted elsewhere, they end with the component.
- **Demand mode.** A plugin that moves objects outside a prop write calls `node.changed()`, so the
  loop draws a frame.
- **Types.** `declare module "solid-tiga" { interface TigaPluginProps { rigidBody?: "dynamic" } }`
  adds the prop to every element.

The inspector is the API's second user, after `<Editor>`. `createInspector()` is a plugin
that maps each three object to the element that built it. Its `tree()` walks three's scene
graph, not Tiga's element tree, so objects no element built (a `<primitive>`'s insides, a
helper added by hand) and children drawn through a portal appear where three draws them, and a
held element moved to another parent appears once. Ids follow the element, so `args` that
rebuild the object keep the id. What it returns is plain JSON, with three objects in props
given as `{ ref: id }`, so a devtools panel or an MCP server can take it as it is. Values are
read when asked: `useFrame` moves objects without a prop, so `subscribe()` (built on the
`change` hook) only says the shape or the props changed, and a panel reads a selected object
again on its own clock. Reading never asks for a frame.

- **Uniforms.** In development, `useUniform()` registers each uniform it makes, and the tree lists it
  under every material that uses it. Only a compile shows which ones do: a uniform inside `Fn()` is not
  in the material's graph, and one component often makes a uniform that another's material uses. So the
  registry wraps the node's `generate()`, which three calls for each shader the node goes into, and
  notes the ids of the nodes that material holds. three keys its shaders by the same ids, so a second
  material with the same graph, which three does not compile again, is found too. A uniform that no
  drawn material uses is under the scene: one for compute, for the fog, or on a hidden mesh.
- **Preview.** `inspector.preview(id, prop, value)` sets a prop as JSX sets it, or a uniform's
  `"value"` as its signal does, with the same errors, and asks for a frame. The signal still owns the
  value: its next change replaces the preview, and no file is written. `inspect()` gives both sides,
  what the code gave last in `props` and what three holds now in `values`.

Pointer events don't use this API yet. They may move onto it once it has settled.

## Shaders (L3)

A TSL graph is a value, so it could be written straight from signals: `colorNode={color(tint())}`.
That works, and compiles the material again on every change, because three can't tell which part of
a new graph is new. `useUniform(source)` (`solid-tiga/tsl`) keeps the graph and changes a value: it
returns three's own uniform node, reads `source` in an effect and writes what it gives.

- **Why a hook.** A component body runs once in Solid, so a graph built there is built once, with no
  dependency list. A plain node also works inside `Fn()`, in compute and in several materials, where
  a prop or a JSX tag could not reach.
- **Frames.** three never says that a uniform changed, so in demand mode the hook asks for the frame,
  and only when the value differs. `loop.trace()` shows it as `uniform heat in <Lava>`.
- **Values.** They go through the same code as props (`set-value.ts`), so arrays, one number for all
  axes and colors behave the same, and a bad one is `TIGA_E008`. The type can't change after the
  shader is compiled for it: another type or array length is `TIGA_E023`. A vector is copied, never kept.
- **Time.** three's `time` reads `performance.now()` and asks for nothing, so in demand mode it stands
  still. Tiga's `time` and `deltaTime` read the loop whose `tick()` is running, and ask it for one
  more frame when three updates them. three updates only what it draws, so a culled or unmounted
  material lets the canvas rest. One node serves every canvas, each on its own clock.
- **Compute.** `useStorage()` makes a buffer and `useCompute()` a compute pass, each freed one
  microtask after its component goes: three frees neither by itself. `once` runs at mount, before
  that frame draws. Otherwise the pass is a `useFrame()` that dispatches, with the same phases and
  options, so it keeps a demand canvas awake only while it runs. `build` is tracked, so a signal read in
  it compiles again. One read inside `Fn()` is not followed, because three runs that part later. A
  value that moves goes through `useUniform()`.
- **Compute is WebGPU only.** three's WebGL 2 backend runs it as transform feedback. Tested on r187,
  each element can read and write its own slot of an `instancedArray()`; reading a neighbour, writing
  another slot or writing an `attributeArray()` gives wrong numbers with no error. Tiga can't tell
  from outside which one a shader does, so both hooks throw `TIGA_E024` there. For a pass that keeps
  to its own slot, call `renderer.compute()` yourself.
- **Compile loops.** In development, a material that gets another node in five frames within two
  seconds is reported once per place, with `useUniform()` as the fix.
- **Its own entry.** Only `solid-tiga/tsl` imports `three/tsl`. An app without shaders loads none of
  it.

## Frame loop (L1)

Each frame runs in phases:

| Phase    | Runs                                | Use for                                    |
| -------- | ----------------------------------- | ------------------------------------------ |
| `input`  | once per frame                      | pointer and keyboard state                 |
| `fixed`  | 0..n times at a fixed step (1/60 s) | physics                                    |
| `update` | once per frame                      | game logic, animation (`useFrame` default) |
| `late`   | once per frame                      | follow cameras, constraints                |
| `render` | once per frame                      | draw; a subscriber here can take over      |

**Tiga flushes between phases.** After each phase, and after each `fixed` step, the loop calls
`flush()`. A signal you write in `update` reaches three before `late` reads it. If Tiga flushed only
before `render`, a follow camera in `late` would always be one frame behind, which is the lag
reported in solid-three#79.

`createFrameLoop()` (`packages/tiga/src/loop.ts`) has no clock and no renderer of its own. The
platform calls `loop.tick(now, draw)` from its frame callback: `<Canvas>` from
`requestAnimationFrame`, `renderTest()` from `advance()` on a fixed clock.

- `useFrame(callback, phase)` runs your callback for as long as the component lives.
- `useThree()` returns the scene, camera, renderer and loop. Both hooks read a context that
  `withTiga()` provides.
- `createPortal(children, container)` mounts a second root into another Object3D, with `scene`
  swapped in the context. Render-target portals wait for the ecosystem phase.
- `fixed` runs at most 5 steps per frame and drops the rest. A tab that comes back from the
  background doesn't replay a burst of physics.

**Demand mode.** `<Canvas>` defaults to `frameloop="demand"`: Tiga draws a frame only when
something changed. The renderer reports when it applies a new prop value, rebuilds an object, or adds or
removes a node, and the platform turns that into `loop.invalidate()`. Setting the same value again
(`[1, 0, 0]` twice) doesn't count, and neither do event handlers or text.

The Solid way to animate is a signal written in `useFrame` with `autoInvalidate: false`. The
signal reaches its prop in that phase's flush, which asks for the next frame only if the value
changed, so the loop runs while something moves and stops once it settles.

By default a mounted `useFrame` also asks for the next frame after every frame it ran in. That
default is for code ported from R3F, which moves three objects directly where Solid can't see it.
`running` pauses a callback: Tiga reads the accessor in an effect, so a signal and an async memo
both work, and a pending value counts as paused. A change made on a three object outside
`useFrame`, such as OrbitControls moving the camera on a drag, is invisible to Solid, so call
`invalidate()` yourself. On start-up Tiga draws every frame until the scene settles, as a guard
against GPU resets.

**The first frame.** Before the first tick `<Canvas>` calls `renderer.compileAsync()`, so the browser
compiles the scene's shaders side by side while the page stays responsive. No frame runs until
that ends: `useFrame` starts, at time 0, with the frame that shows. If the compile fails, Tiga draws
anyway and three reports the shader. Five things still compile when they are drawn:

- Shadow maps. three skips the shadow pass in `compileAsync()`, and has no other way to prepare it.
- Objects added later, a model behind `<Loading>` included. Waiting for their shaders would make
  every `<Show>` appear late. To prepare one yourself, call
  `renderer.compileAsync(object, camera, scene)` before you add it.
- Objects outside the camera's view at the start, such as one that `useFrame` moves into view.
- Everything on WebGL 2. There `compileAsync()` never ends when an object is removed while it runs.
- Scenes with a `render` subscriber. It draws into targets of its own, which need other pipelines.

three compiles from a list it made at the start, so an object removed meanwhile is uploaded after
its `dispose()`. `<Canvas>` notes those and disposes them again.

**Why a frame ran.** `loop.trace()` records every ask for a frame, the ones `invalidate()`
coalesces too, with its reason: a prop, an insert or a removal from the renderer, an
`invalidate()` and its source, or the `useFrame` that kept the loop awake. Each ask also says
whether it was made during a frame or between frames (an event, a timer). The renderer reports
changes before it coalesces them, and only does the work while a listener is attached.

`watchWastedFrames()` builds on it. A demand loop that never rests is fine while it draws something
new, so the watcher waits until the loop has kept itself awake for two seconds, with no ask from
outside a frame, and then compares two samples of the scene's world matrices, visibility, materials
and lights. Equal samples mean wasted frames, and it reports the callbacks that asked for them. A
frame that a shader's `time` or a compute pass asked for counts as moving. It can't see other
changes it doesn't sample, such as a TSL uniform or a texture drawn into, so the report names
callbacks and leaves the verdict to you.

**Leaks.** Tiga disposes what it builds, so an unmounted `<boxGeometry>` is freed. What it doesn't
build stays on the GPU until someone calls `dispose()`: `<mesh geometry={new BoxGeometry()}>`, a
texture made in a component, a `<primitive>`'s insides. `watchLeaks()` walks what the scene
reaches on each `check()`: Tiga's element tree and three's children, with geometries, materials,
their textures, and the scene's background and environment. A resource that was reachable, is no
longer, never fired `dispose` and stayed out past a grace period (a second by default, so a prop
swapped back and forth is not a leak) is reported once, with the element and component that last
held it. It skips what a cache keeps (`useLoader` marks its values), `dispose={null}` subtrees and
the geometry and material three's constructors make by themselves. It holds resources through
`WeakRef`s, and a resource collected without `dispose()` is reported too, since the renderer's
counts never drop for it. While it watches, it also records
what Tiga inserts or sets as a prop, so something mounted and unmounted between two checks is
still seen, and a dispose in `onCleanup` (which runs before Tiga removes the node) is heard. It doesn't see storage buffers: `useStorage()` frees its own, and an
`instancedArray()` you make is yours to dispose (`node.value.dispose()`). It is a dev tool: component names come from Solid's dev
owners, and three's constructor defaults are only recorded in dev builds. Checks run on a timer, not per frame, because a resting demand loop draws no frames.

**Ordering.** Within a phase, a callback can name itself and list `after` and `before` names.
Those edges win over `priority`; a name nobody has yet is ignored until a callback takes it, and a
cycle throws `TIGA_E020`.

## What Tiga takes from Solid 2's graph

| Solid 2 structure | What Tiga uses it for                                                                                            | Phase |
| ----------------- | ---------------------------------------------------------------------------------------------------------------- | ----- |
| ownership tree    | disposal: when an owner goes away, the objects and resources it created go with it, children first               | 1     |
| dirty tracking    | `frameloop="demand"` with no manual `invalidate()`: only a prop effect that applies a new value requests a frame | 2     |
| graph edges       | devtools' why-it-rendered walks from a three prop back to the signal write                                       | 5     |

Tiga's runtime never reads Solid's internals. The devtools use Solid's public dev API instead:
`OBSERVE` (diagnostics, records, attribution) and debug names, which exist only in development
builds of `solid-js`.

## Built for coding agents

- Every error has a code, a fix and a section in [Errors](errors.md). A misspelt tag suggests the
  nearest real one. A prop value that three would silently draw wrong throws `TIGA_E008`.
- The JSX types come from the runtime catalogue, so an agent gets a type error instead of a
  runtime surprise.
- `renderTest()` from `@solid-tiga/test` draws a scene headless on Dawn and returns pixels, GPU
  counters and a scene snapshot. An agent can check its own change.
- `llms.txt` at the repo root lists what an agent needs to know and where to read more.
- `tiga({ mcp: true })` serves tiga-mcp from the dev server: the agent reads the scene the
  browser draws (tree, objects, frame reasons, leaks, renderer stats).

**tiga-mcp.** The scene lives in the page, so the MCP server is a relay in the dev server. An
agent posts JSON-RPC to `/__tiga/mcp` (MCP's Streamable HTTP transport, answered with plain
JSON, no session and no stream, so no dependency). The server picks the open page, sends the
call over Vite's HMR channel, and waits for its reply. A page is forgotten when its socket
closes, so a reload leaves one page, not two; a call with several pages open asks which. The page module,
`@solid-tiga/web/mcp`, loads before the app and sets the devtools hook, because an element
reads its plugins once, when it is created: an inspector added after the scene mounted would
see nothing. `<Canvas>` wraps its scene with `withDevtools()`, which mounts the hook's
plugins and registers the canvas; while no hook is set it is the scene code itself. Every
answer is text written for an agent, capped (`depth`, `maxNodes`) so a large scene doesn't
flood its context. A request carrying an `Origin` outside this machine is refused, so another
site open in the browser, or one using DNS rebinding, can't read the scene.

## Compiler

`@solidjs/compiler` is Solid's native JSX compiler, built on Oxc. With `generate: "universal"` and
`moduleName: "solid-tiga"`, your JSX turns into calls on Tiga's renderer.

`@solid-tiga/vite` wraps `@solidjs/vite-plugin` and compiles with `generate: "dynamic"`, so one
file can hold both DOM and 3D tags. Tags in Solid's DOM lists (`DOMElements`, `SVGElements`,
`MathMLElements`) compile to `@solidjs/web`. Every other tag compiles to `solid-tiga`. A component
such as `<Canvas>` bridges the two. Putting a DOM tag directly inside a Tiga tag is a compile error.

- **Name clashes.** `audio`, `line`, `path` and `source` are both DOM or SVG tags and three
  classes. They compile for the DOM unless you list them in `tigaTags`.
- **Custom elements** such as `my-widget` aren't in Solid's lists. Add them to `domTags`.
- **No DOM.** `dom: false` compiles everything with `generate: "universal"`, for NativeScript.
- **Client only.** Dynamic mode has no server output, so `ssr` and `start` throw `TIGA_E006`.

NativeScript tags and Tiga tags can't share a file yet: dynamic mode accepts only the `dom`
override.

## Editor (dev only)

`tiga({ editor: true })` and `<Editor>` from `@solid-tiga/web/editor` let you drag objects in the
browser and keep the result in your source file.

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

- **Tagging.** On the dev server, the first Vite pass adds `__tigaSource="file:line:column:hash"`
  to every Tiga element. It runs before any other pass, and only when the code still equals the
  file on disk, so the position is the one you see in your editor. The renderer keeps the prop
  for itself, like `attach`, and plugins read it as `node.source`. An element inside the
  callback of `<For>`, `<Index>`, `<Repeat>` or `.map()` also gets `__tigaList="<For>"`
  (`node.list`): the editor locks it even while the list holds one item. A component used twice
  can't be seen from one file, so the editor also counts live objects per tag. Builds carry no
  tags.
- **Selecting.** `<Editor>` is a plugin. A click raycasts the scene and walks up from the hit to
  the nearest element with a tag, then attaches three's `TransformControls` to it.
- **Writing.** When a drag ends, the new value goes over Vite's HMR channel, not over HTTP, so
  another site open in the browser can't post one. The server rewrites only the attribute's
  value, rounded to 4 decimals, or adds the attribute after the last one. It refuses an
  expression (`position={pos()}`), an element that also sets `position-x`, a file it didn't tag,
  and a file someone else changed since. `<Editor>` itself refuses an element that draws more
  than one object. Either way the object goes back to where it was, so the page never shows a
  change the file doesn't have. Ctrl+Z writes the previous value back.
- **Other props.** A click also hands `onSelect` the element and its tagged material and
  geometry. `read()` asks the server (`tiga:read`) for the literals the file holds, so a panel
  offers only what can be written and knows the value to undo to. `commit()` shows the value with
  `applyProps` and writes it like a drag. The server writes numbers, strings, booleans and lists
  of numbers. A string a JSX attribute can't hold as is goes in braces. It adds only a missing
  transform: an attribute added before a `{...props}` spread would lose to it. It never writes
  `args`, since the page skips the HMR update for its own write and would not rebuild. Writes
  and reads on one file wait for each other, so two quick edits don't both start from the old
  file.
- **Staying in sight.** One drag can't take a scale axis below a tenth of where it began:
  TransformControls otherwise passes through 0, and an object at scale 0 can't be seen or clicked
  again. A move stops at 90% of `camera.far`, because dragging along the axis that points at the
  camera can throw an object past the far plane in one pixel.
- **No remount.** The page already shows the value just written, so the server skips the HMR
  update for its own write and the selection stays. Tags on the page then point into an older
  version of the file. The server keeps each version's changes and moves the position along them,
  so the next drag still finds its element.

## Worker simulations (L4, planned)

The goal: run a heavy simulation, such as a Rust soft-body crate compiled to WebAssembly with SIMD,
on its own Web Worker, and have Tiga show the result at 60 fps without per-vertex work on the main
thread. The bar we measure against is
[Forged's Squishies](https://casestudies.forged.build/lab-squishies/): 13,785 tetrahedra and 16
XPBD substeps per 60 Hz tick, in 4 to 7.5 ms on one worker.

Tiga won't ship a physics engine. It will define the bridge, `@solid-tiga/worker`, so any crate
that speaks its protocol can plug in.

- **Bulk data skips Solid.** Positions and normals travel as typed arrays straight into
  `BufferAttribute`s or GPU storage buffers. Signals carry only coarse state: the grabbed body,
  material parameters, gravity, solver stats. A signal per vertex would put tens of thousands of
  nodes into Solid's graph every frame.
- **Transport.** With cross-origin isolation (COOP and COEP headers), a `SharedArrayBuffer` holds
  three buffers and an atomic index of the newest finished frame, so neither side waits. Without
  it, transferable `ArrayBuffer`s go back and forth through `postMessage`, one frame later. The
  bridge picks one and tells you which.
- **Clock.** The worker owns the simulation clock and never waits for the main thread. The main
  thread reads the newest frame in `update` and can interpolate between the last two in `late`.
- **Input.** Pointer events already carry `point`, `face` and `uv`. The bridge turns them into
  commands (grab, drag, release, impulse), sent in the `input` phase and applied at the next
  substep.
- **Upload.** Only changed ranges get uploaded. Rebuilding the render mesh from the simulation cage
  runs as a WebGPU compute pass, not on the CPU.
- **Lifetime.** The worker and its WebAssembly memory belong to the component that started them.
  Unmount it and the worker stops and its GPU buffers are freed.
- **Errors.** A worker that throws or dies, or a browser without WebAssembly SIMD (Safari before
  16.4), produces a coded error you can catch with `<Errored>`. A crate can ship a scalar build as
  a fallback.
- **Tests.** Node runs WebAssembly SIMD, so the same crate runs inside `renderTest()`, and `step(n)`
  drives it on the same thread for repeatable pixels.
- **NativeScript.** The adapter loads the native build behind the same command protocol.

```tsx
// A sketch, not an API yet.
const sim = useWorkerSim(() => new Worker(new URL("./gel.worker.ts", import.meta.url), { type: "module" }))
<mesh onPointerDown={(event) => sim.send({ grab: event.point })}>
  <simGeometry source={sim} body={0} />
  <meshPhysicalMaterial transmission={1} />
</mesh>
```

## What Tiga won't do

- Run React code or drei components unchanged.
- Support Solid 1. solid-three 0.2 already covers it.
- Copy every R3F feature. Tiga follows its API where that helps you, not everywhere.
- Invent a scene file format. JSX stays the source of truth, even for the editor.
- Become a framework-agnostic core with React, Vue or Svelte bindings.
