# Tiga

A three.js renderer for [Solid 2](https://github.com/solidjs/solid), built on `@solidjs/universal`,
WebGPU first. "Tiga" is Indonesian for "three".

<p align="center">
  <img src="docs/assets/stack.svg" width="960" alt="Left: a Solid 2 app over solid-js, split into @solidjs/web for the DOM and solid-tiga, a thin renderer of about 16 kB gzip with Canvas, for real three.js objects drawn by WebGPURenderer on WebGPU. Right: the layers planned on top: L0 renderer done, L1 runtime done, L2 devtools in 0.2, L3 node materials, L4 ecosystem, L5 editor, over web, test and NativeScript adapters." />
</p>

> **`0.2.0`** is out: the editor, devtools, tiga-mcp, and a canvas that draws only when something
> changed. Coming from 0.1, read [From 0.1 to 0.2](docs/migrating-0.2.md).
>
> **`0.3.0-beta.3`** is on npm's `next` tag: shaders driven by signals, and one pointer move per
> frame. Read [From 0.2 to 0.3](docs/migrating-0.3.md).
>
> Agents: read [llms.txt](llms.txt) then the [skill](packages/tiga/skills/solid-tiga/SKILL.md).

## Install

```sh
npm install solid-tiga solid-js @solidjs/universal three
npm install @solid-tiga/web            # <Canvas>, WebGPU, pointers
npm install -D @solid-tiga/vite        # DOM + Tiga JSX in one file
npm install -D @solid-tiga/test webgpu # renderTest() on Dawn
```

Needs Solid 2 (`solid-js` ^2.0.4) and three r187 or r188 (`three` 0.187 or 0.188). Import from `solid-tiga`,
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

Compile with `@solid-tiga/vite`. Signals update the one prop that read them: no re-render, no
diff. The canvas draws only when something changed (`frameloop="demand"`). `ref` is a renderer node (`node.object` is the three object). Many similar meshes → one
`InstancedMesh` + `useFrame` + `<primitive>`, not N `<mesh>` prop bindings.

## Tools

They run on the Vite dev server; production builds carry none of them.

| Tool                                                              | What it does                                                                                           | Turn it on                            |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| [Editor](packages/web/README.md#editing-the-scene-in-the-browser) | click an object, drag it or change a prop in a panel, and the edit is written back to your `.jsx` file | `tiga({ editor: true })` + `<Editor>` |
| [Devtools](packages/vite/README.md#devtools)                      | the solid-start-devtools dock, with each prop effect named in its Timeline                             | `tiga()` + `@solidjs/start-devtools`  |
| [tiga-mcp](packages/vite/README.md#tiga-mcp)                      | a coding agent lists objects in the live scene, traces frames and finds leaks                          | `tiga({ mcp: true })`                 |

The data behind them is plain API from `solid-tiga`, for your own panel or a test:

- `loop.trace()` says why each frame drew, and `watchWastedFrames()` catches an idle scene that
  keeps drawing.
- `watchLeaks()` names each geometry, material and texture that left the scene without
  `dispose()`, and the component that held it.
- `createInspector()` gives the scene tree, with each element's component, props and values, and each
  shader's uniforms. Its `preview()` edits them on the page.

## Packages

| Package                    | Role                            |
| -------------------------- | ------------------------------- |
| `solid-tiga`               | renderer (platform-free)        |
| `@solid-tiga/web`          | browser `<Canvas>`              |
| `@solid-tiga/test`         | headless `renderTest()` on Dawn |
| `@solid-tiga/vite`         | DOM + Tiga JSX plugin           |
| `@solid-tiga/nativescript` | iOS / Android (not shipped yet) |

## Docs

| Doc                                               | When to open it                        |
| ------------------------------------------------- | -------------------------------------- |
| [llms.txt](llms.txt)                              | first stop for agents                  |
| [Skill](packages/tiga/skills/solid-tiga/SKILL.md) | writing / reviewing Tiga JSX           |
| [R3F → Tiga](docs/r3f-port.md)                    | porting a Fiber scene                  |
| [0.2 → 0.3](docs/migrating-0.3.md)                | upgrading an app                       |
| [0.1 → 0.2](docs/migrating-0.2.md)                | upgrading an app                       |
| [TypeGPU](docs/typegpu.md)                        | shaders in TypeScript                  |
| [Errors](docs/errors.md)                          | any `TIGA_E###`                        |
| [Troubleshooting](docs/troubleshooting.md)        | blank canvas / device lost             |
| [Benchmarks](benchmarks/results/SUMMARY.md)       | measured frame costs                   |
| [Architecture](docs/architecture.md)              | how the renderer is wired              |
| [Roadmap](docs/roadmap.md)                        | what ships next                        |
| [Upcoming](docs/upcoming.md)                      | native targets and WASM, not built     |
| [AGENTS.md](AGENTS.md)                            | repo commands and hard rules           |
| [Changelog](CHANGELOG.md)                         | what changed, and migrations           |
| [Demos](examples/demos)                           | runnable examples                      |
| [Paper birds](examples/flock)                     | a TypeGPU Kit simulation drawn by Tiga |

## License

MIT
