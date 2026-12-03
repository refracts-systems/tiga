# Tiga

A three.js renderer for [Solid 2](https://github.com/solidjs/solid), built on `@solidjs/universal`,
WebGPU first. "Tiga" is Indonesian for "three".

> **Status: Phase 1 done, pre-release.** The renderer core, resources, headless tests and the Vite
> plugin work and are tested; Phase 2 (`<Canvas>`, frame loop, events, loaders) is next. Nothing
> usable is on npm yet. See [docs/roadmap.md](docs/roadmap.md). Agents: start at [llms.txt](llms.txt).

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
