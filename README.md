<p align="center">
  <a href="https://solid-tiga.xyz"><img src="docs/assets/solid-tiga.svg" width="960" alt="solid-tiga: a field of ice blocks, one of them orange and lifted out. Write three.js as Solid 2 JSX. A signal moves one object. Nothing else runs." /></a>
</p>

<p align="center">
  <a href="https://solid-tiga.xyz/learn/">Docs</a> ·
  <a href="https://solid-tiga.xyz/demos/">Demos</a> ·
  <a href="https://solid-tiga.xyz/learn/from-r3f/">Coming from React Three Fiber</a> ·
  <a href="https://solid-tiga.xyz/core/errors/">Errors</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

# Tiga

Tiga lets you write a three.js scene as [Solid 2](https://github.com/solidjs/solid) JSX. A
`<mesh>` is a real three.js `Mesh`, and a signal sets the one property that reads it. It draws with
WebGPU first. "Tiga" is Indonesian for "three".

Coming from 0.2? Read [From 0.2 to 0.3](https://solid-tiga.xyz/learn/upgrading/). Coding agents start with
[llms.txt](https://solid-tiga.xyz/llms.txt), then the [skill](packages/tiga/skills/solid-tiga/SKILL.md).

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
      <ambientLight />
      <mesh position={[x(), 0, 0]} onClick={() => setX((v) => v + 1)}>
        <boxGeometry />
        <meshStandardMaterial color="orange" />
      </mesh>
    </Canvas>
  )
}
```

Click the box and it moves. Compile the file with `@solid-tiga/vite`.

- The component runs once. A signal updates the one prop that reads it, with no re-render and no diff.
- The canvas draws only when something changed (`frameloop="demand"`).
- A `ref` gets Tiga's node. The three.js object is `node.object`.
- For thousands of similar meshes, use one `InstancedMesh` and write its matrices in `useFrame`.

## How it fits

<p align="center">
  <img src="docs/assets/stack.svg" width="960" alt="A cut through a block of ice. On top, your app in one .jsx file. Below it solid-js. On the left side @solidjs/web, DOM nodes and the browser. On the right side solid-tiga, a thin layer, then three.js and WebGPU." />
</p>

Solid already has a renderer for the page, `@solidjs/web`. Tiga is the same kind of renderer for
three.js. Both follow the same signals, so a button in the page can move a box in the scene.

## Tools

They run on the Vite dev server; production builds carry none of them.

| Tool                                                                             | What it does                                                                                           | Turn it on                            |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| [Editor](https://solid-tiga.xyz/editor/)                                         | click an object, drag it or change a prop in a panel, and the edit is written back to your `.jsx` file | `tiga({ editor: true })` + `<Editor>` |
| [Devtools](https://solid-tiga.xyz/learn/devtools-and-editor/)                    | the solid-start-devtools dock, with each prop effect named in its Timeline                             | `tiga()` + `@solidjs/start-devtools`  |
| [tiga-mcp](https://solid-tiga.xyz/learn/coding-agents/#let-it-look-at-the-scene) | a coding agent lists objects in the live scene, traces frames and finds leaks                          | `tiga({ mcp: true })`                 |

The data behind them is plain API from `solid-tiga`, for your own panel or a test:

- `loop.trace()` says why each frame drew, and `watchWastedFrames()` catches an idle scene that
  keeps drawing.
- `watchLeaks()` names each geometry, material and texture that left the scene without
  `dispose()`, and the component that held it.
- `createInspector()` gives the scene tree, with each element's component, props and values, and each
  shader's uniforms. Its `preview()` edits them on the page.

## Packages

| Package                                            | What it does                                    |
| -------------------------------------------------- | ----------------------------------------------- |
| [`solid-tiga`](https://solid-tiga.xyz/core/)       | the renderer, with no code for any one platform |
| [`@solid-tiga/web`](https://solid-tiga.xyz/web/)   | `<Canvas>` for the browser                      |
| [`@solid-tiga/vite`](https://solid-tiga.xyz/vite/) | compiles DOM and three.js tags in one file      |
| [`@solid-tiga/test`](https://solid-tiga.xyz/test/) | draws a scene in Node and reads its pixels      |
| `@solid-tiga/nativescript`                         | iOS and Android, not released yet               |

## Docs

| Doc                                                              | When to open it                        |
| ---------------------------------------------------------------- | -------------------------------------- |
| [llms.txt](https://solid-tiga.xyz/llms.txt)                      | first stop for agents                  |
| [Skill](packages/tiga/skills/solid-tiga/SKILL.md)                | writing / reviewing Tiga JSX           |
| [R3F → Tiga](https://solid-tiga.xyz/learn/from-r3f/)             | porting a Fiber scene                  |
| [0.2 → 0.3](https://solid-tiga.xyz/learn/upgrading/)             | upgrading an app                       |
| [0.1 → 0.2](docs/migrating-0.2.md)                               | upgrading an app                       |
| [TypeGPU](https://solid-tiga.xyz/learn/typegpu/)                 | shaders in TypeScript                  |
| [Errors](https://solid-tiga.xyz/core/errors/)                    | any `TIGA_E###`                        |
| [Troubleshooting](https://solid-tiga.xyz/learn/troubleshooting/) | blank canvas / device lost             |
| [Benchmarks](benchmarks/results/SUMMARY.md)                      | measured frame costs                   |
| [Architecture](docs/architecture.md)                             | how the renderer is wired              |
| [Roadmap](docs/roadmap.md)                                       | what ships next                        |
| [Upcoming](docs/upcoming.md)                                     | native targets and WASM, not built     |
| [AGENTS.md](AGENTS.md)                                           | repo commands and hard rules           |
| [Changelog](CHANGELOG.md)                                        | what changed, and migrations           |
| [Demos](https://solid-tiga.xyz/demos/)                           | runnable examples                      |
| [Paper birds](examples/flock)                                    | a TypeGPU Kit simulation drawn by Tiga |

## License

MIT
