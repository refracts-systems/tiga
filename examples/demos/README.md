# Tiga demos

One Solid 2 + Vite app (`@solid-tiga/vite`) with fifteen scenes on one `<Canvas>`. Hash
routes match `src/demos/*.jsx` (`#props`, `#model`, …). Agents: open a demo file for the
pattern it teaches; shared shell is `src/viewport.jsx` + `src/main.jsx`.

| Hash         | File            | What to copy from it                                                                  |
| ------------ | --------------- | ------------------------------------------------------------------------------------- |
| `#props`     | `props.jsx`     | signals → single props; `useFrame` spin                                               |
| `#list`      | `list.jsx`      | keyed `<For>`, disposal on remove                                                     |
| `#texture`   | `texture.jsx`   | `useResource`, `<Loading>`, `isPending` / `latest`                                    |
| `#shader`    | `shader.jsx`    | TSL material: `useUniform()`, `time`, on the demand loop                              |
| `#compute`   | `compute.jsx`   | `useStorage()`, `useCompute()`: seed once, step in `fixed`, pause                     |
| `#mixed`     | `mixed.jsx`     | DOM + SVG + Tiga tags in one file                                                     |
| `#extend`    | `extend.jsx`    | `extend()`, `<primitive>`, attach paths                                               |
| `#events`    | `events.jsx`    | hover / click / `onPointerMissed`                                                     |
| `#model`     | `model.jsx`     | `useLoader` preload, `useGraph`, `dispose={null}`, pierce                             |
| `#portal`    | `portal.jsx`    | `createPortal(() => …, container)`                                                    |
| `#demand`    | `demand.jsx`    | the default demand loop: `running`, `trace()`, `watchWastedFrames()`, `watchLeaks()`  |
| `#parity`    | `parity.jsx`    | `<Canvas>` options, `useThree()` size/viewport                                        |
| `#drag`      | `drag.jsx`      | pointer capture, wheel, optimistic `action`                                           |
| `#viewer`    | `viewer.jsx`    | a product viewer with R3F habits, on the demand loop                                  |
| `#editor`    | `editor.jsx`    | `<Editor>` with a props panel; `pnpm dev` only                                        |
| `#inspector` | `inspector.jsx` | `createInspector()` in `<Plugins>`: the scene as data, `preview()` edits a TSL shader |
| `#error`     | `error.jsx`     | planted `TIGA_E001` inside `<Errored>`                                                |

## Run

```sh
pnpm install
pnpm build
pnpm -C examples/demos dev
```

http://localhost:5173 — counters under the canvas are `renderer.info.memory`. Needs WebGPU;
blank canvas / device lost → [troubleshooting](../../docs/troubleshooting.md).
