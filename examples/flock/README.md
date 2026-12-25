# Paper birds

Thousands of birds that keep away from a kite you hold and from the towers. The simulation runs on
[TypeGPU Kit](https://docs.swmansion.com/typegpu-kit/), and Tiga draws it. Both work in the same GPU
buffers on the same device, so no position ever goes through the CPU.

```sh
pnpm install && pnpm build
pnpm --filter @solid-tiga/flock dev
```

| File                         | Holds                                                                                              |
| ---------------------------- | -------------------------------------------------------------------------------------------------- |
| [`flock.ts`](src/flock.ts)   | the simulation: the kit's neighbour grid and one compute shader. No Solid, no three.               |
| [`Flock.tsx`](src/Flock.tsx) | the bridge: `useStorage()` buffers handed to the kit, signals written to its uniforms, the drawing |
| [`Scene.tsx`](src/Scene.tsx) | towers, kite and light, in Tiga JSX                                                                |
| [`state.ts`](src/state.ts)   | the signals. One list of towers drives the meshes and the simulation.                              |

What to take from it:

- **Tiga owns the buffers.** `useStorage()` makes them and frees them with the component. The kit
  borrows the `GPUBuffer`, which exists once three has drawn with it, so `Flock` builds the simulation
  in its first `useFrame`.
- **Step in `useFrame`.** Its `update` phase runs before the draw, and the queue keeps that order. With
  `running` off the simulation stops and the canvas rests, but a new colour still draws.
- **Signals become uniforms.** A render effect writes the kit's settings when one changes. Nothing
  compiles again.

WebGPU only. The bridge reads `renderer.backend.device` and `.get()`, which are three internals, and the
kit marks its grid as unstable: pin the versions, and expect to touch `Flock.tsx` when they move.
[`flock.test.tsx`](test/flock.test.tsx) notices when they do.
