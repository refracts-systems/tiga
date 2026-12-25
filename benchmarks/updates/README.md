# What one state change costs

Tiga, React Three Fiber, Threlte and TresJS, from a state write until the three.js object holds the
new value.

```sh
cd benchmarks/updates
pnpm install --ignore-workspace
pnpm start
```

Click **Start** and keep the tab in front, about six minutes. This folder is not part of the pnpm
workspace: it has its own lockfile, and tests the published packages.

## What is the same

- N × mesh, box and basic material in each library's own canvas, drawing on demand. One number per
  mesh changes: `position.x`.
- The renderer is empty, so drawing and the GPU are left out. The frame request a change makes is in.
- **Local:** each mesh's component holds its value (`useState`, signal, `$state`, `ref`).
- **Lifted:** the parent holds the list: an immutable array with a `memo` item in React, a store in
  Solid, a `$state` array in Svelte, a `reactive` array in Vue.
- **Uniform:** each mesh's component holds a value, and a TSL uniform in its node material follows it:
  `useUniform()` in Tiga, an effect or a watcher that writes `.value` and asks for a frame in the
  others, which have no hook for it. What changes is the uniform's value, not `position.x`.
- Each library's own flush ends an update: `flushSync` of `@react-three/fiber`, `flush()`,
  Svelte's `flushSync()`, `await nextTick()`.
- Before and after timing, the page checks that every update reached the right mesh, that no other
  mesh moved, and that no mesh was recreated.
- One production build and one fresh page per library; the order changes each pass.

"three.js, by hand" is `mesh.position.x = x`: what a ref and a frame callback cost in any of them.

## What it does not say

- Nothing about drawing, start-up, memory or bundle size.
- React is timed with `flushSync`, one update at a time. An app that sets state many times in one
  event pays once.
- The React Compiler is not used.
