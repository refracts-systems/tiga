# Troubleshooting

Problems that are not Tiga errors, so they have no `TIGA_E###` code, but that stop a scene from
showing. Each section names the symptom, how to confirm it, and the fix.

## The canvas stays empty and the GPU driver resets (laptops with two GPUs)

**Symptom.** The canvas is blank. The console shows `DXGI_ERROR_DEVICE_HUNG` or
`DXGI_ERROR_DEVICE_RESET`, three logs `Invalid Texture ... is invalid due to a previous error`, and
on AMD a "driver timeout" dialog appears. After a few resets Chrome turns off hardware acceleration
for the session (`chrome://gpu` shows "GPU process crashed too many times"), and then
`requestAdapter()` returns `null`.

**Confirm.** Open `chrome://gpu` and find "Dawn Info". If both an `<Integrated GPU>` and a
`<Discrete GPU>` are listed, the browser uses the integrated one by default. A plain three.js
`WebGPURenderer` page with one box hangs too, so the cause is the driver, not the scene.

**Fix.**

1. Windows Settings → System → Display → Graphics: set the browser (or the app that embeds it) to
   **High performance**, so it runs on the discrete GPU.
2. Quit the browser completely and start it again; the session that crashed keeps acceleration off.
3. Optional: update the integrated GPU's driver.

**Why `<Canvas>` starts anyway.** Its checks find WebGPU missing, not a driver that hangs. On this
laptop `requestAdapter()` returns a normal adapter (`vendor: "amd", architecture: "gcn-5"`, not a
fallback), Chrome's GPU blocklist does not block the driver, and `init()` succeeds; the GPU hangs
only once it has work. No browser API reports that in advance. `<Canvas>` limits the damage
instead: after a reset it refuses that adapter for an hour with [`TIGA_E015`](errors.md#tiga_e015),
so reloads and hot updates do not hang the machine again and again.

**Apps that embed a browser.** Electron apps, such as the Claude desktop app's browser pane, have
their own entry in the Windows graphics settings, separate from Chrome's. If they are not listed
they run on the integrated GPU even when Chrome is set to High performance. For an app from the
Microsoft Store (MSIX), choose **Add an app → Microsoft Store app**, pick it, set **High
performance**, and restart the app. Check which GPU a page gets without drawing anything:
`(await navigator.gpu.requestAdapter()).info` in its console.

`requestAdapter({ powerPreference: "high-performance" })` does not help here: Chrome ignores the
option on Windows ([crbug.com/369219127](https://crbug.com/369219127)).

Seen on an AMD Radeon integrated GPU with an NVIDIA RTX 3050 beside it. Dawn in Node
(`renderTest()`) picked the NVIDIA GPU and was not affected.

## three falls back to WebGL and then fails

**Symptom.** `Cannot read properties of null (reading 'getSupportedExtensions')`, or a scene that
renders through WebGL when WebGPU was expected.

**Cause.** `WebGPURenderer` falls back to WebGL when `navigator.gpu.requestAdapter()` returns
`null`. It does the same when the adapter gives no device. If the canvas already has a WebGPU context, the
WebGL context is `null` too.

**Fix.** Use `<Canvas>` from `@solid-tiga/web`: it calls `requestAdapter()` before creating the
renderer, checks `renderer.backend.isWebGPUBackend` after `init()`, and throws
[`TIGA_E009`](errors.md#tiga_e009) instead of drawing through WebGL. With your own
`WebGPURenderer`, do both checks yourself.

To draw through WebGL on purpose, set `<Canvas fallback="webgl2">`. It decides before the renderer
touches the canvas: with no `navigator.gpu` or no adapter, it builds the renderer with
`forceWebGL: true`, so no WebGPU context gets in the way. A retry (`reset()` of the `<Errored>`)
starts on a new canvas, so a GPU that was lost can come back as WebGL 2.

## A shader draws on WebGPU and not on WebGL 2, or the other way around

**Symptom.** One object is missing or black, the rest of the scene draws, and the console has a shader
error: `'fn' : syntax error` on WebGL 2, or `Function is not a WGSL code` on WebGPU.

**Cause.** `wgslFn()` holds WGSL, which only WebGPU reads, and `glslFn()` holds GLSL, which only WebGL 2
reads. `ShaderMaterial` and `onBeforeCompile` work on neither: three's `WebGPURenderer` draws a
`ShaderMaterial` black and ignores `onBeforeCompile`.

**Fix.** Write the shader in TSL, which three translates for both. To keep a function you have, write it
twice and choose by `renderer.backend.isWebGPUBackend` in `onCreated`. Atomics, `workgroupArray()`,
`textureStore()` and compute need WebGPU whatever the syntax.

## The device is lost mid-session

`<Canvas>` stops its loop and throws [`TIGA_E010`](errors.md#tiga_e010) with three's reason and
message. Catch it with `<Errored>` and remount, or reload. With your own `WebGPURenderer`, set
`renderer.onDeviceLost`; without it the loop keeps running against a dead device and the canvas
stays blank.

## A demand canvas shows an old frame, or never rests

With the default `frameloop="demand"`, Tiga draws only for changes it can see. A texture loaded
with plain `TextureLoader().load()`, three's own TSL `time`, or an object moved from a timer
can stay frozen; a `useFrame` that calls `controls.update()` keeps the canvas drawing. The list
of cases and fixes is in [Demand mode: what Tiga can't see](r3f-port.md#demand-mode-what-tiga-cant-see).
`frame_trace` in tiga-mcp names what asked for each frame.

## The page freezes when the scene or an object first shows

**Cause.** The browser compiles a shader when something is first drawn with it, and the page waits.
On WebGPU, `<Canvas>` compiles the first frame's shaders ahead (Tiga 0.3), but not shadow maps, nor objects that
come later.

**Fix.** Use fewer different materials: meshes whose materials build the same shader share it.
For a heavy object you add later, prepare it first with
`await renderer.compileAsync(object, camera, scene)` and add it after. With shadows, leave
`castShadow` off meshes whose shadow nobody sees.

## A shader compiles again and again

**Symptom.** Dragging a control or animating a value makes the scene stutter, and in development the
console says `[tiga] <...> colorNode in <Lava> got a new TSL node in 5 frames within 2 seconds`.

**Cause.** A signal is read inside the TSL graph: `colorNode={mix(cold, hot, heat())}`. Each change
builds a new node. three can't tell what changed in it, so it builds the shader again.

**Fix.** Build the graph once, in the component body, and give it the changing value as a uniform:

```tsx
import { useUniform } from "solid-tiga/tsl" // Tiga 0.3 or later

const heat = useUniform(() => props.heat)
return <T is={MeshStandardNodeMaterial} colorNode={mix(cold, hot, heat)} />
```

Setting another node is right when the graph itself changes, such as a switch between two looks.

## A shader with `time` stands still

**Symptom.** Under `frameloop="demand"` a shader that uses `time` moves only while something else
changes.

**Cause.** `time` comes from `three/tsl`. It asks for no frames.

**Fix.** Import `time` and `deltaTime` from `solid-tiga/tsl` (Tiga 0.3 or later). They keep the canvas drawing while the
material is on screen.
