# Upcoming: native targets and WASM

Ideas that are checked but not built. The [roadmap](roadmap.md) has the phases; this page holds what
we know before one starts. Findings are from 2026-12-26, and all of these projects move fast: check
again before you build on them.

## Where it could go

| Package                    | Runs on                                                 | Heavy CPU work (kernels)                                                          | State                                                               |
| -------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `@solid-tiga/web`          | browsers                                                | WASM                                                                              | released                                                            |
| `@solid-tiga/nativescript` | iOS and Android, with native UI                         | Android: WASM. iOS: a native library, because NativeScript's V8 there has no WASM | placeholder, Phase 4                                                |
| `@solid-tiga/threert`      | desktop first; ThreeRT also builds Android and iOS apps | desktop: WASM. Mobile: not checked                                                | name only; `@solid-tiga/web` already ran there with two workarounds |

All three can support WASM kernels except NativeScript on iOS. So a kernel needs two builds from one
source: WASM, and a native ARM64 library. Zig can target both. Tiga's core stays in JavaScript: it
writes props to three objects, and crossing into WASM for each write would likely cost more than it
saves.

## NativeScript (Phase 4)

What helps:

- `@nativescript/canvas` 3.0 has demos of three's `WebGPURenderer`, one with a million particles.
- `@nativescript-community/solid-js` 2.0.1 is built on Solid 2 and `@solidjs/universal`, as Tiga is.

What to solve:

- [ ] Draw one Tiga cube on Android. `@nativescript/canvas` develops against three 0.184; Tiga needs
      0.187 or newer.
- [ ] Present each frame: its README calls `context.presentSurface()` after `render()`.
- [ ] Write the `PlatformAdapter`: surface, size, frames, pointer events, asset loading.
- [ ] Repeat it on iOS. This needs a Mac. JavaScript runs there without a JIT, so measure frame cost.

## ThreeRT

[ThreeRT](https://threert.dev) runs three.js with its own `WebGPURenderer`, without a browser.
[`examples/flock`](../examples/flock) ran on its Windows host (commit `0bcd833`, RTX 3050): 4,000
birds, compute shaders and shadows, 60 simulation steps a second. The simulation and its bridge did
not change.

- [ ] Template slots: ThreeRT's DOM reads Solid's `<!>` as text, so the first HTML panel fails.
      Writing `<!---->` in the bundle fixes it. Report it, or do it in a plugin.
- [ ] `<Canvas background>` is CSS behind the canvas and shows black there. `scene.background` works.
- [ ] Check the HTML panel and the pointer in a real window, then an Android build.
- [ ] Decide if this needs a package at all, or a page in the docs.

## WASM kernels

For work whose result the CPU needs: physics, collisions, pathfinding, building meshes. What is only
drawn belongs in a compute shader.

The bridge is already designed: `@solid-tiga/worker`, in
[Worker simulations](architecture.md#worker-simulations-l4-planned). It takes any simulation that
speaks its protocol, and the NativeScript adapter loads a native build behind the same one. A Zig
kernel plugs in there; it needs no second bridge.

- [ ] Write one kernel in Zig, such as collisions of 10,000 objects, and measure it against
      optimised JavaScript with the upload to the GPU included.
- [ ] Go on only if it is at least twice as fast.
- [ ] Run the same source as WASM in a browser and on Android, and as a native library on iOS.
- [ ] Only then consider a compiler (`"use wasm"` functions in TypeScript). Look at
      [tsn](https://github.com/typenoon/tsn) first: it compiles a TypeScript subset to C.
- [ ] Ship it as its own package that works without Tiga. An adapter only loads the right build.
