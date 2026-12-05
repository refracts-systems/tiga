# Tiga demos

The five Phase 1 demos. They form one Solid 2 app, built with `@solid-tiga/vite`, so DOM and Tiga
JSX share files.

| Demo                     | Shows                                                                          |
| ------------------------ | ------------------------------------------------------------------------------ |
| Reactive props           | signals set one three property each; a number `scale` sets every axis          |
| Keyed list and disposal  | removing a box disposes its geometry; a shuffle disposes nothing               |
| Shared texture           | `solid-tiga/resource`: one load, a `<Loading>` fallback, disposal at zero refs |
| DOM and Tiga in one file | HTML, SVG and three tags in one file, reading one signal                       |
| Planted error            | a misspelt tag throws `TIGA_E001`; `<Errored>` contains it                     |

## Run

```sh
pnpm install
pnpm build                         # the demos use the packages' built output
pnpm -C examples/demos dev
```

Open http://localhost:5173. The counters under the canvas are three's `renderer.info.memory`.

## Notes

- `src/viewport.jsx` wraps `<Canvas>` from `@solid-tiga/web` in `<Errored>`, adds the lights, and
  polls `renderer.info.memory` for the counters.
- It needs WebGPU. On a laptop with two GPUs, Windows may run the browser on the integrated one;
  if the canvas stays empty or the GPU driver resets, see
  [docs/troubleshooting.md](../../docs/troubleshooting.md).
