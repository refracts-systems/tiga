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

`requestAdapter({ powerPreference: "high-performance" })` does not help here: Chrome ignores the
option on Windows ([crbug.com/369219127](https://crbug.com/369219127)).

Seen on an AMD Radeon integrated GPU with an NVIDIA RTX 3050 beside it. Dawn in Node
(`renderTest()`) picked the NVIDIA GPU and was not affected.

## three falls back to WebGL and then fails

**Symptom.** `Cannot read properties of null (reading 'getSupportedExtensions')`, or a scene that
renders through WebGL when WebGPU was expected.

**Cause.** `WebGPURenderer` falls back to WebGL when `navigator.gpu.requestAdapter()` returns
`null`. If the canvas already has a WebGPU context, the WebGL context is `null` too.

**Fix.** Use `<Canvas>` from `@solid-tiga/web`: it calls `requestAdapter()` before creating the
renderer, checks `renderer.backend.isWebGPUBackend` after `init()`, and throws
[`TIGA_E009`](errors.md#tiga_e009) instead of drawing through WebGL. With your own
`WebGPURenderer`, do both checks yourself.

## The device is lost mid-session

`<Canvas>` stops its loop and throws [`TIGA_E010`](errors.md#tiga_e010) with three's reason and
message. Catch it with `<Errored>` and remount, or reload. With your own `WebGPURenderer`, set
`renderer.onDeviceLost`; without it the loop keeps running against a dead device and the canvas
stays blank.
