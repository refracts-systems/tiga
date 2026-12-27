# From 0.2 to 0.3

0.3 is in beta, on npm's `next` tag. Upgrade every Tiga package you
have in one command. Each asks for `solid-tiga` at its own version, so npm stops with `ERESOLVE` when
you upgrade them one by one:

```sh
npm install solid-tiga@next @solid-tiga/web@next @solid-tiga/vite@next @solid-tiga/test@next
```

A package that was a dev dependency stays one.

One thing you may have to change: how often `onPointerMove` runs. Scenes without that handler need
nothing, unless a `useFrame` has to run before the scene shows. If you write TSL shaders, 0.3 also replaces some code you wrote by hand: see
[the end of this page](#shaders-optional).

## `onPointerMove` runs once per frame

A mouse can send ten moves in one frame, and in 0.2 each one was a raycast and a handler call.
`<Canvas>` now keeps the moves until the frame starts and delivers the last one of each pointer.
The same holds for `onPointerOver`, `onPointerOut`, `onPointerEnter` and `onPointerLeave` when a move
causes them.

A drag, a hover color or a tooltip needs no change:

- The handler runs before the frame's `useFrame` callbacks, so what it changes is drawn in that
  same frame.
- A waiting move is delivered before a down, up, cancel, leave, wheel, double click or context menu.
  A drag ends where the pointer was released.
- Two fingers get a move each, and a mouse button pressed or released during a drag is never skipped.
- A move that runs no handler still draws nothing in a demand canvas.

Check your code for these:

| Your handler                                                      | Do this                                                                                                                        |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| draws a line through every point                                  | read `event.coalesced`: every move since the last call, oldest first                                                           |
| counts moves, or adds up small steps                              | use `event.coalesced.length`, or the distance from the last `event.x` and `event.y`                                            |
| calls `event.nativeEvent.preventDefault()` or `stopPropagation()` | too late: the browser's event is over. To stop a touch from scrolling the page, set the CSS `touch-action: none` on the canvas |
| reads `event.nativeEvent.currentTarget` or `offsetX`              | use `event.x` and `event.y`. The browser clears `currentTarget` once its event is over                                         |

```tsx
<mesh
  onPointerMove={(event) => {
    // Surface pixels, as event.x and event.y.
    for (const { x, y } of event.coalesced) stroke.push([x, y])
  }}
/>
```

`event.nativeEvent.getCoalescedEvents()` has only the points the browser merged into that one
event. For all of them, call it on each `native` in `event.coalesced`.

`useThree().pointer` follows every move, as before. `renderTest()`'s `t.pointer("move", x, y)`
still runs the handlers before it returns.

A platform built on `createEvents()` keeps one call per move until it passes `onMoveWaiting` and
calls `deliverMoves()` at the start of its frame.

## `useFrame` starts with the frame that shows

On WebGPU, `<Canvas>` now compiles the scene's shaders before its first frame, and runs no `useFrame`
until that ends. An animation starts where you see it start, instead of having run during the compile.
Code that used `useFrame` to do something as early as possible, such as a loading bar, goes in
`onSettled` or in the page. `onCreated` still runs before the first frame.

## Shaders (optional)

Nothing here is required: TSL code from 0.2 runs as before. `solid-tiga/tsl` is new and does these
for you.

| In 0.2 you wrote                                                      | In 0.3                                                                             |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `uniform(0)`, an effect that writes `.value`, and `invalidate()`      | `useUniform(() => props.heat)`                                                     |
| `frameloop="always"` for a shader with three's `time`                 | `time` from `solid-tiga/tsl`, and the demand loop                                  |
| `instancedArray()`, `renderer.compute()` in a `useFrame`, `dispose()` | `useStorage()` and `useCompute()`                                                  |
| `needsUpdate = true` after changing `transparent`, `side` or `map`    | nothing, when the change is a prop. Still needed on a material you change yourself |

In development, a material that gets a new TSL node frame after frame is now reported in the console,
with the fix.
