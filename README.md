# Tiga

A three.js renderer for [Solid 2](https://github.com/solidjs/solid), built on `@solidjs/universal`,
WebGPU first. "Tiga" is Indonesian for "three".

> **Status: Phase 1, pre-release.** The renderer core works and is tested in Node. Nothing is
> published to npm yet. See [docs/roadmap.md](docs/roadmap.md).

```tsx
import { createSignal } from "solid-js"
import { Scene } from "three"
import { render, rootOf } from "tiga"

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

| Package              | For                                          |
| -------------------- | -------------------------------------------- |
| `tiga`               | the renderer; platform-free                  |
| `@tiga/web`          | browsers                                     |
| `@tiga/test`         | headless tests                               |
| `@tiga/nativescript` | iOS and Android through NativeScript (later) |

## Docs

- [Architecture](docs/architecture.md): layers, packages, adapters, frame phases, non-goals
- [Roadmap](docs/roadmap.md): phases and exit checks
- [Errors](docs/errors.md): every `TIGA_E###` code and its fix
- [AGENTS.md](AGENTS.md): commands and rules for contributors, human or not

## License

MIT
