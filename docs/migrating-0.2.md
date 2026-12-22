# From 0.1 to 0.2

No export was removed and no tag or prop was renamed. What changes is when the canvas draws and
where a loading scene waits. Most scenes need nothing; check the three points below.

Upgrade every Tiga package together, since they release at one version:

```sh
npm install solid-tiga@^0.2.0 @solid-tiga/web@^0.2.0
npm install -D @solid-tiga/vite@^0.2.0 @solid-tiga/test@^0.2.0
```

Until 0.2.0 is published, use `@next` instead of `@^0.2.0`.

`solid-js` (^2.0.4) and `three` (0.187.x) stay as they were.

## 1. The canvas draws only when something changed

`<Canvas>` now defaults to `frameloop="demand"`; 0.1 drew every frame. Tiga asks for a frame when
a prop it set changed, an element came or went, the canvas resized, a pointer handler ran, or a
`useFrame` is mounted. Those need no change:

```tsx
// Works as before: a mounted useFrame keeps the canvas drawing.
useFrame(({ delta }) => {
  mesh.rotation.y += delta
})
```

A change Tiga can't see needs a call. Look for code that moves a three object from a timer, a
socket, a worker or a loader's callback:

```tsx
const { invalidate } = useThree()
socket.onmessage = (event) => {
  mesh.position.x = Number(event.data)
  invalidate()
}
```

If a scene looks frozen after the upgrade, this is why. To go back to drawing every frame, set
`<Canvas frameloop="always">`. The full list of what Tiga can't see is in
[Demand mode](r3f-port.md#demand-mode-what-tiga-cant-see). `renderTest()` still defaults to
`"always"`, so tests keep their frame counts.

## 2. A `useFrame` that draws nothing keeps the canvas awake

This is not wrong, but the canvas then never rests. A callback that only reads, counts or updates
controls can opt out:

```tsx
useFrame(() => frames++, { autoInvalidate: false })

// OrbitControls: draw on "change" instead of on every frame.
useFrame(() => controls.update(), { autoInvalidate: false })
invalidateOn(controls)
```

To pause an animation, pass a signal: `useFrame(callback, { running: playing })`. The first frame
after a rest gets a `delta` of at most 1/60 s, so `+= delta` carries on where it stopped. `time`
counts the rest too, so `Math.sin(time)` can jump.

`watchWastedFrames()` names a callback that keeps an idle canvas drawing.

## 3. `<Canvas>` has its own `<Loading>`

A model that loads in the scene no longer holds back the page around the canvas. A `<Loading>` you
put around `<Canvas>` therefore stops showing its fallback. Move the fallback into the scene:

```tsx
// 0.1
<Loading fallback={<p>Loading…</p>}>
  <Canvas>
    <Model />
  </Canvas>
</Loading>

// 0.2: the fallback is made of Tiga tags
<Canvas loading={<Placeholder />}>
  <Model />
</Canvas>
```

For a DOM overlay, set a signal from the scene once the model lands and show the overlay until
then. A `<Loading>` inside the scene works as before. `renderTest()` wraps its scene the same way.

## TypeScript

`<Canvas>` in a `.tsx` file was an error in 0.1 (TS2786). Remove any cast or `@ts-expect-error`
you added for it. `Canvas` is now typed as returning Solid's `Element`, so code that calls
`Canvas(props)()` itself needs a cast.

## New and optional

Nothing here is on by default, except that `tiga()` mounts the devtools dock when your
`package.json` lists `@solidjs/start-devtools` (turn it off with `devtools: false`).

- [`<Editor>`](../packages/web/README.md#editing-the-scene-in-the-browser): drag an object or
  change a prop in the browser, and your source file changes.
- [tiga-mcp and devtools](../packages/vite/README.md): the live scene for a coding agent, and named
  effects in Solid's devtools.
- `<T is={Class}>`, `<Plugins>`, `createInspector()`, `watchLeaks()`, `loop.trace()`.
- `<Canvas fallback="webgl2">` for browsers without WebGPU.

The [changelog](../CHANGELOG.md) has every change.
