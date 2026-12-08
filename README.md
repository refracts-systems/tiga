# Tiga

A three.js renderer for [Solid 2](https://github.com/solidjs/solid), built on `@solidjs/universal`,
WebGPU first. "Tiga" is Indonesian for "three".

<p align="center">
  <img src="docs/assets/stack.svg" width="960" alt="Left: a Solid 2 app over solid-js, split into @solidjs/web for the DOM and solid-tiga, a thin renderer of about 12 kB gzip, for real three.js objects drawn by WebGPURenderer on WebGPU. Right: the layers planned on top: L0 renderer done, L1 runtime done, L2 devtools, L3 node materials, L4 ecosystem, L5 editor, over web, test and NativeScript adapters." />
</p>

> **Status: beta, 0.1.0-beta.1.** Phases 1–2.5 are done; Phase 3 published the first benchmark
> table in [`benchmarks/results/SUMMARY.md`](benchmarks/results/SUMMARY.md). The 0.1 API is
> frozen — bug and performance fixes only unless a benchmark forces a break. Mass updates use
> one `InstancedMesh` + `useFrame` + `<primitive>` (drei-shaped `<Instances>` helpers wait for
> Phase 7). See [docs/roadmap.md](docs/roadmap.md) and [CHANGELOG.md](CHANGELOG.md). Agents:
> start at [llms.txt](llms.txt).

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
- [R3F → Tiga](docs/r3f-port.md): every line that must change when porting
- [Benchmarks](benchmarks/results/SUMMARY.md): Phase 3 published numbers (scale, instancing, R3F)
- [Errors](docs/errors.md): every `TIGA_E###` code and its fix
- [Troubleshooting](docs/troubleshooting.md): WebGPU that does not start or loses its device
- [Skill](packages/tiga/skills/solid-tiga/SKILL.md): prop rules and R3F habits that break here
- [Demos](examples/demos): the five Phase 1 demos, one Vite app
- [AGENTS.md](AGENTS.md): commands and rules for contributors, human or not

## License

MIT
