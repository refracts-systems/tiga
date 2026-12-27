# AGENTS.md

Tiga is a three.js renderer for Solid 2, built on `@solidjs/universal`, WebGPU first. This file is
for coding agents and people. Read it before changing anything; read `docs/architecture.md` before
changing a public API.

## Commands

Run from the repo root. Node 24+, pnpm 12 (`corepack enable`).

| Command          | What it does                                                          |
| ---------------- | --------------------------------------------------------------------- |
| `pnpm install`   | Install. Versions come from the catalog in `pnpm-workspace.yaml`.     |
| `pnpm test`      | Vitest, in Node. Compiles `.tsx` with Oxc and `@solidjs/compiler`.    |
| `pnpm typecheck` | `tsc --noEmit` (TypeScript 7) over every package, test and script.    |
| `pnpm lint`      | oxlint. Warnings fail.                                                |
| `pnpm fmt`       | oxfmt, writes. `pnpm fmt:check` only checks (CI runs this).           |
| `pnpm build`     | tsdown (Rolldown) per package, `.d.ts` from Oxc, publint on output.   |
| `pnpm check`     | All of the above in CI order. Run it before you say a change is done. |

## Toolchain

Everything compiles through Oxc. No Babel, no esbuild. One exception in the packages, for one test:
`unplugin-typegpu` (which parses with Babel) compiles `packages/test/test/typegpu.test.tsx`, because
apps that follow `docs/typegpu.md` use it. The docs site is outside this rule: its code editor at
`/play/` compiles in the reader's browser with `@solidjs/babel-plugin`, because the browser build of
Solid's Oxc compiler needs threads, and so special response headers.

- **Bundling:** tsdown on Rolldown. Each package has a `tsdown.config.ts`.
- **Declarations:** `isolatedDeclarations` is on, so every export needs an explicit type. Oxc
  writes the `.d.ts` files; `tsc` only type-checks.
- **JSX:** `scripts/solid-universal.ts` strips types with `oxc-transform`, then compiles JSX with
  `@solidjs/compiler` (`generate: "universal"`, `moduleName: "solid-tiga"`). The same plugin works in Vite
  (Vitest) and Rolldown. Apps use `@solid-tiga/vite` instead, which compiles with `generate: "dynamic"`
  so DOM tags go to `@solidjs/web` and the rest to `solid-tiga`. See `docs/architecture.md#compiler`.
- **Lint and format:** oxlint (`.oxlintrc.json`), oxfmt (`.oxfmtrc.json`).

## Packages

The core package is `solid-tiga` (npm rejects `tiga` as too close to `ti-ga`). Import from
`solid-tiga`, never `tiga`. Platform packages live under `@solid-tiga/`. The folder is still
`packages/tiga`.

| Package                    | Path                    | Holds                                                                                                                                                                                           | Status                       |
| -------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| `solid-tiga`               | `packages/tiga`         | renderer, catalogue, JSX types, errors, adapter and frame types, plugins, `createInspector()`; `solid-tiga/resource` cache, `solid-tiga/tsl` (`useUniform`, `time`, `useStorage`, `useCompute`) | done                         |
| `@solid-tiga/web`          | `packages/web`          | browser `PlatformAdapter`; `<Canvas>`, `startCanvas()`; `/editor` (`<Editor>`), `/mcp` (`connectMcp()`)                                                                                         | done                         |
| `@solid-tiga/test`         | `packages/test`         | headless adapter; `renderTest()` draws on Dawn, reads pixels                                                                                                                                    | done                         |
| `@solid-tiga/nativescript` | `packages/nativescript` | NativeScript adapter                                                                                                                                                                            | private placeholder, Phase 4 |
| `@solid-tiga/vite`         | `packages/vite`         | Vite plugin: DOM and Tiga JSX in one file (`tiga()`); `editor` and `mcp` options for the dev server                                                                                             | done, client builds only     |

`solid-js`, `@solidjs/universal` and `three` are peer dependencies of `solid-tiga`. Platform packages take
`solid-tiga` as a peer.

## Hard rules

1. **`solid-tiga` imports nothing from a platform.** No `@solidjs/web`, no `@nativescript/*`, no
   `@solid-tiga/*`, no `window`, `document`, `navigator`, `requestAnimationFrame` or `fetch` in
   `packages/tiga/src`. Go through `PlatformAdapter`. oxlint enforces this.
2. **Solid's client build only.** In Node, `solid-js` resolves to its server build, where signals do
   not update the renderer. Vitest sets the `browser` condition; any other Node entry point needs
   `node --conditions=browser`.
3. **Flush at every frame phase boundary** (`input`, `fixed` per step, `update`, `late`, `render`),
   not only before rendering. See `packages/tiga/src/frame.ts`.
4. **Disposal follows ownership.** Tiga disposes only what it constructed, one microtask after
   `removeNode`, so a node moved elsewhere in the same tick survives. User code never calls
   `dispose()` on Tiga-created objects. Shared resources (a texture on many meshes) go through
   `solid-tiga/resource`: `useResource(cache, key)` holds a reference while its owner lives, and the
   cache disposes the value one microtask after the last reference goes. Never dispose a cached
   value by hand.
5. **Every thrown error is a `TigaError`** with a code `TIGA_E###`, a message, a fix, and a section
   in `docs/errors.md`. Add the code to `packages/tiga/src/errors.ts` and the docs in the same
   change. Never reuse a code.
6. **Lockstep versions.** Every package releases at the same version; platform packages pin `solid-tiga`
   to it. Third-party versions live only in the catalog.
7. **`any` only inside `packages/tiga/src/renderer.ts`**, where three objects are duck-typed, and
   only with the oxlint disable comment.
8. **English** for code, comments, docs, commits and issues.

## Not built yet

Do not call these; they are in the spec, not in the code. Each lands in the phase named.

| API                                            | Phase |
| ---------------------------------------------- | ----- |
| NativeScript adapter                           | 4     |
| `solid-tiga/gpu`                               | 6     |
| `@solid-tiga/tanstack`, helpers, physics, post | 7     |

## Writing a Tiga app with Solid 2

Coming from React Three Fiber, read `packages/tiga/skills/solid-tiga/SKILL.md` first (in an app:
`node_modules/solid-tiga/skills/solid-tiga/SKILL.md`): how each prop is applied, and the R3F habits
that break here. `packages/tiga/test/skill.test.tsx` keeps it true.

Each rule below cost a failed run while building `examples/demos`. Solid 2's dev build names the
diagnostic in brackets; its repair guide is
`node_modules/solid-js/skills/reactivity-diagnostics/SKILL.md`.

| Do                                                                                                                                                       | Not                                                                        | Otherwise                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Put DOM and Tiga tags in a `.jsx` file compiled by `@solid-tiga/vite`; bridge them with a component                                                      | a `<div>` directly inside a `<mesh>`                                       | compile error                                                 |
| Call `render(..., rootOf(scene))` in the component body                                                                                                  | in `onSettled`                                                             | `[PRIMITIVE_IN_FORBIDDEN_SCOPE]`                              |
| Write signals in event handlers, `onSettled`, or a timer; mark state written from a boundary fallback or `onCleanup` `{ ownedWrite: true }`              | in a component body, a fallback, `onCleanup`, or an effect inside render() | `[REACTIVE_WRITE_IN_OWNED_SCOPE]`, then `[REACTIVITY_HALTED]` |
| Return nothing or a cleanup from an effect's apply: `(v) => { setX(v) }`                                                                                 | `(v) => setX(v)`, which returns the value                                  | "invalid cleanup value", then `[REACTIVITY_HALTED]`           |
| Read props in JSX or a memo                                                                                                                              | at the top of a component body                                             | `[STRICT_READ_UNTRACKED]`, and the value never updates        |
| Show a held async change: `latest(source)` on the control, `isPending(() => source())` for a busy state                                                  | leave the screen unchanged while a load holds the write                    | `[SILENT_HOLD]`                                               |
| Give vectors one number per `set()` argument, or one number for every axis (`scale={2}`)                                                                 | `scale={[2]}`, a string position                                           | `TIGA_E008`                                                   |
| Check `requestAdapter()`, `backend.isWebGPUBackend` and `onDeviceLost` when you set up a renderer yourself                                               | trust `WebGPURenderer` to fail loudly                                      | a blank canvas; see `docs/troubleshooting.md`                 |
| Take the three object from a ref's node: `<mesh ref={(node) => (mesh = node.object)}>`, then `useFrame(({ delta }) => { mesh.rotation.y += delta })`     | `ref={(m) => m.rotation...}` as in R3F                                     | `undefined` reads: the ref gets a `RendererNode`              |
| Call `useFrame()` and `useThree()` in the body of a component inside `<Canvas>` or `renderTest()`                                                        | in an event handler or effect, or under a plain `render()`                 | `TIGA_E011`                                                   |
| Under `frameloop="demand"`, call `useThree().invalidate()` after changing a three object directly (`mesh.rotation.y += delta`, OrbitControls `"change"`) | expect a direct change to draw                                             | the canvas keeps the old frame                                |

## Tests

- Tests live in `packages/*/test/*.test.{ts,tsx}` and run in Node, no browser.
- A behaviour change comes with a test that fails without it.
- Render into `rootOf(new Scene())` and assert on the three objects. After a signal write, call
  `flush()` before asserting. After a removal, await one microtask before asserting disposal.
- To check what is drawn, use `renderTest()` from `@solid-tiga/test`: `await t.render()`, then
  `t.pixel(x, y)` (0–1, top left is 0, 0), `t.gpu()` and `t.snapshot()`. Always `await t.dispose()`.
  It renders on Dawn (`webgpu` package): the GPU locally, Mesa's lavapipe on Linux CI
  (`apt install mesa-vulkan-drivers`). No adapter is `TIGA_E007`.

## Commits

Commit messages follow [Conventional Commits 1.0](https://www.conventionalcommits.org/en/v1.0.0/).
Pull request titles use the same format, because a squash merge turns the title into the commit.

```
<type>(<scope>): <subject>

<body: what changed and why, wrapped at 72>

<footer: BREAKING CHANGE: ..., Refs #12, Co-Authored-By: ...>
```

**Type** (required):

| Type       | Use for                                                   |
| ---------- | --------------------------------------------------------- |
| `feat`     | a new public API or behaviour                             |
| `fix`      | a bug fix                                                 |
| `perf`     | a change that only makes something faster or smaller      |
| `refactor` | a code change with no behaviour change                    |
| `test`     | tests only                                                |
| `docs`     | docs, AGENTS.md, comments only                            |
| `build`    | tsdown, tsconfig, package.json, the pnpm catalog          |
| `ci`       | `.github/workflows`                                       |
| `chore`    | anything else: formatting, lint config, repo housekeeping |
| `revert`   | reverting an earlier commit (`revert: <its subject>`)     |

**Scope** (optional): the package or area touched. `tiga` (the core package), `web`, `test`, `nativescript`,
`tanstack`, `vite`, `devtools`, `deps`, `agents`. Leave it out when a change spans several.

**Subject:** imperative mood, lower case, no full stop, at most 72 characters including the prefix.
"add", "fix", "remove", "rename", not "added" or "adds".

**Breaking changes:** `!` after the type or scope (`feat(tiga)!: rename rootOf to createRoot`) and
a `BREAKING CHANGE:` footer that says what to change. Before 1.0 a breaking change bumps the minor
version.

Examples:

```
feat(tiga): add extend() for registering three classes
fix(web): read devicePixelRatio on every resize
ci: bump actions to their Node 24 majors
docs(agents): standardize commit messages on Conventional Commits
build(deps): bump three to 0.188.0
```

Keep each commit to one change. Do not commit `dist/`. Do not push or publish without the
maintainer asking. Releases publish from a pushed version tag; see
[docs/releasing.md](docs/releasing.md).
