# Browser benches (GPU, touch, native)

```sh
pnpm -C benchmarks/browser dev:gpu
pnpm -C benchmarks/browser dev:touch
pnpm build && pnpm -C benchmarks/browser native
```

`native` builds for production and opens a page that times WebGPU by hand, plain three.js and Tiga on
your GPU: the browser side of `../native/`.

See `../gpu/README.md` and `../touch/README.md`.
