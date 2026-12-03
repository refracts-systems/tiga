# @solid-tiga/web

The browser platform adapter for [Tiga](https://github.com/refracts-systems/tiga), a three.js
renderer for Solid 2. `createWebAdapter(canvas)` gives a WebGPU surface, resize events, pointer
input, `requestAnimationFrame` scheduling and asset loading.

> **Alpha.** `<Canvas>`, built on this adapter, arrives in Phase 2. Until then set up
> `WebGPURenderer` yourself; [examples/demos](https://github.com/refracts-systems/tiga/tree/main/examples/demos)
> shows how.

```sh
npm install @solid-tiga/web@next solid-tiga@next
```

MIT licensed.
