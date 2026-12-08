# Tiga

A three.js renderer for [Solid 2](https://github.com/solidjs/solid), built on `@solidjs/universal`,
WebGPU first. "Tiga" is Indonesian for "three".

<p align="center">
  <img src="docs/assets/stack.svg" width="960" alt="Left: a Solid 2 app over solid-js, split into @solidjs/web for the DOM and solid-tiga, a thin renderer of about 12 kB gzip, for real three.js objects drawn by WebGPURenderer on WebGPU. Right: the layers planned on top: L0 renderer done, L1 runtime done, L2 devtools, L3 node materials, L4 ecosystem, L5 editor, over web, test and NativeScript adapters." />
</p>

> **Beta `0.1.0-beta.1`** on npm under `next` (`solid-tiga@latest` is an empty 0.0.0). The 0.1
> API is frozen. Agents: read [llms.txt](llms.txt) then the
> [skill](packages/tiga/skills/solid-tiga/SKILL.md).

## Install

```sh
npm install solid-tiga@next solid-js @solidjs/universal three
npm install @solid-tiga/web@next                 # <Canvas>, WebGPU, pointers
npm install -D @solid-tiga/vite@next             # DOM + Tiga JSX in one file
npm install -D @solid-tiga/test@next webgpu      # renderTest() on Dawn
```

Needs Solid 2 (`solid-js` ^2.0.4) and three r187 (`three` 0.187.x). Import from `solid-tiga`,
never `tiga`.

## Example

```tsx
import { Canvas } from "@solid-tiga/web"
import { createSignal } from "solid-js"

export default function App() {
  const [x, setX] = createSignal(0)
  return (
    <Canvas>
      <mesh position={[x(), 0, 0]} onClick={() => setX((v) => v + 1)}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="orange" />
      </mesh>
    </Canvas>
  )
}
```

Compile with `@solid-tiga/vite`. Signals update the one prop that read them — no re-render, no
diff. `ref` is a renderer node (`node.object` is the three object). Many similar meshes → one
`InstancedMesh` + `useFrame` + `<primitive>`, not N `<mesh>` prop bindings.

## Packages

| Package                    | Role                            |
| -------------------------- | ------------------------------- |
| `solid-tiga`               | renderer (platform-free)        |
| `@solid-tiga/web`          | browser `<Canvas>`              |
| `@solid-tiga/test`         | headless `renderTest()` on Dawn |
| `@solid-tiga/vite`         | DOM + Tiga JSX plugin           |
| `@solid-tiga/nativescript` | iOS / Android (not shipped yet) |

## Docs

| Doc                                               | When to open it              |
| ------------------------------------------------- | ---------------------------- |
| [llms.txt](llms.txt)                              | first stop for agents        |
| [Skill](packages/tiga/skills/solid-tiga/SKILL.md) | writing / reviewing Tiga JSX |
| [R3F → Tiga](docs/r3f-port.md)                    | porting a Fiber scene        |
| [Errors](docs/errors.md)                          | any `TIGA_E###`              |
| [Troubleshooting](docs/troubleshooting.md)        | blank canvas / device lost   |
| [Benchmarks](benchmarks/results/SUMMARY.md)       | measured frame costs         |
| [Architecture](docs/architecture.md)              | how the renderer is wired    |
| [Roadmap](docs/roadmap.md)                        | what ships next              |
| [AGENTS.md](AGENTS.md)                            | repo commands and hard rules |
| [Demos](examples/demos)                           | runnable examples            |

## License

MIT
