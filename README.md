# Tiga

A three.js renderer for [Solid 2](https://github.com/solidjs/solid), built on `@solidjs/universal`,
WebGPU first. "Tiga" is Indonesian for "three".

<p align="center">
  <img src="docs/assets/stack.svg" width="960" alt="Left: a Solid 2 app over solid-js, split into @solidjs/web for the DOM and solid-tiga, a thin renderer of about 12 kB gzip, for real three.js objects drawn by WebGPURenderer on WebGPU. Right: the layers planned on top: L0 renderer done, L1 runtime done, L2 devtools, L3 node materials, L4 ecosystem, L5 editor, over web, test and NativeScript adapters." />
</p>

> **Status: alpha, 0.0.1-alpha.3.** Phases 1 and 2 are done: the renderer core, resources, headless
> tests and the Vite plugin; `<Canvas>`, the frame loop and `useFrame` (0.0.1-alpha.1); `extend()`,
> `<primitive>`, attach paths and pointer events (0.0.1-alpha.2); `useLoader()`, demand mode and a
> GPU reset guard (0.0.1-alpha.3). **0.0.1-alpha.4** (upcoming) finishes R3F parity: pierced props,
> `dispose={null}`, `useGraph`, `useLoader` arrays/preload, and `createPortal`. Then measurement.
> Expect breaking changes. See [docs/roadmap.md](docs/roadmap.md) and [CHANGELOG.md](CHANGELOG.md).
> Agents: start at [llms.txt](llms.txt).

## Install

Every package is published under the `next` tag. Install with `@next`: `solid-tiga@latest` is
still an empty 0.0.0 placeholder.

```sh
npm install solid-tiga@next solid-js @solidjs/universal three
```

Add the packages you need:

```sh
npm install @solid-tiga/web@next            # browsers: WebGPU canvas, resize, pointer input
npm install -D @solid-tiga/vite@next        # DOM and Tiga JSX in one file
npm install -D @solid-tiga/test@next webgpu # headless tests on Dawn
```

Tiga needs Solid 2 (`solid-js` ^2.0.4) and three r187 (`three` 0.187.x).

## Example

```tsx
import { createSignal } from "solid-js"
import { Scene } from "three"
import { render, rootOf } from "solid-tiga"

const scene = new Scene()
const [x, setX] = createSignal(0)

render(
  () => (
    <mesh position={[x(), 0, 0]}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color="orange" />
    </mesh>
  ),
  rootOf(scene),
)
```

Props are applied straight to three objects with no diffing: a signal change updates the one
property that read it. Vectors, eulers and colors take `set()` arguments (`position={[1, 2, 3]}`),
`args` are constructor arguments, and objects Tiga created are disposed when they leave the tree.

## Packages

The project is Tiga; the core package is `solid-tiga` on npm, because npm treats `tiga` as too
close to an existing package. Every other package lives under `@solid-tiga/`.

| Package                    | For                                          |
| -------------------------- | -------------------------------------------- |
| `solid-tiga`               | the renderer; platform-free                  |
| `@solid-tiga/web`          | browsers                                     |
| `@solid-tiga/test`         | headless tests: `renderTest()` on Dawn       |
| `@solid-tiga/vite`         | Vite plugin: DOM and Tiga JSX in one file    |
| `@solid-tiga/nativescript` | iOS and Android through NativeScript (later) |

## Docs

- [Architecture](docs/architecture.md): layers, packages, adapters, frame phases, non-goals
- [Roadmap](docs/roadmap.md): phases and exit checks
- [Errors](docs/errors.md): every `TIGA_E###` code and its fix
- [Troubleshooting](docs/troubleshooting.md): WebGPU that does not start or loses its device
- [Demos](examples/demos): the five Phase 1 demos, one Vite app
- [AGENTS.md](AGENTS.md): commands and rules for contributors, human or not

## License

MIT
