// The demos' canvas: <Canvas> from @solid-tiga/web, the app's lights, and two
// GPU counters under it. <Canvas> creates the renderer, checks that WebGPU is
// really in use, and runs the frame loop. Its children are Tiga JSX rendered
// under a root it owns, so switching demos unmounts one scene and Tiga
// disposes what it made: the counters show that.
//
// <Errored> catches TIGA_E009 (no WebGPU), TIGA_E010 (device lost) and
// TIGA_E015 (this GPU reset recently). For E015, Retry would refuse again, so
// "Try anyway" clears the record first.
import { createRenderEffect, createSignal, Errored, onSettled } from "solid-js"
import { Canvas, clearGpuResets } from "@solid-tiga/web"
import { PerspectiveCamera } from "three"

const sameCounts = (a, b) => a.geometries === b.geometries && a.textures === b.textures

/**
 * Where the shared camera rests between demos. Demos that move it (Orbit)
 * put it back here when they unmount, instead of wherever it was when they
 * mounted: the next demo may mount before the last one's cleanup runs.
 */
export function homeCamera(camera) {
  camera.position.set(0, 1.5, 9)
  camera.up.set(0, 1, 0)
  camera.lookAt(0, 0, 0)
}

export function Viewport(props) {
  const [gpu, setGpu] = createSignal({ geometries: 0, textures: 0 }, { equals: sameCounts })
  const camera = new PerspectiveCamera(45, 1, 0.1, 100)
  homeCamera(camera)

  let renderer
  const [backend, setBackend] = createSignal("starting")
  // A demo may pass shadowRadius; three reads it as a uniform, so no recompile.
  const [light, setLight] = createSignal()
  createRenderEffect(
    () => [light(), props.canvas?.shadowRadius ?? 1],
    ([node, radius]) => {
      if (node) node.object.shadow.radius = radius
    },
  )
  onSettled(() => {
    const timer = setInterval(() => {
      if (!renderer) return
      const { geometries, textures } = renderer.info.memory
      setGpu({ geometries, textures })
    }, 100)
    return () => clearInterval(timer)
  })

  return (
    <figure class="viewport">
      <Errored
        fallback={(error, reset) => (
          <div class="canvas-failure">
            <strong class="failure">{String(error()?.message ?? error())}</strong>
            {error()?.code === "TIGA_E015" ? (
              <button
                type="button"
                onClick={() => {
                  clearGpuResets()
                  reset()
                }}
              >
                Try anyway
              </button>
            ) : (
              <button type="button" onClick={reset}>
                Retry
              </button>
            )}
          </div>
        )}
      >
        <Canvas
          aria-label={props.label}
          camera={camera}
          background="#14161c"
          frameloop={props.canvas?.frameloop ?? "always"}
          flat={props.canvas?.flat ?? false}
          dpr={props.canvas?.dpr ?? [1, 2]}
          shadows={props.canvas?.shadows ?? true}
          fallback="webgl2"
          onCreated={(state) => {
            renderer = state.renderer
            setBackend(state.backend)
            // Dev only: lets you test device loss from the console with
            // tigaRenderer.backend.device.destroy().
            if (import.meta.env.DEV) globalThis.tigaRenderer = state.renderer
          }}
        >
          {/* The lights belong to the app, not to a demo. */}
          <directionalLight
            ref={(node) => setLight(() => node)}
            position={[3, 5, 4]}
            intensity={2.5}
            castShadow
          />
          <ambientLight color="#cfd8ff" intensity={0.8} />
          {props.children}
        </Canvas>
      </Errored>
      <figcaption>
        <span>
          backend <b data-testid="backend">{backend()}</b>
        </span>
        <span>
          geometries <b data-testid="geometries">{gpu().geometries}</b>
        </span>
        <span>
          textures <b data-testid="textures">{gpu().textures}</b>
        </span>
      </figcaption>
    </figure>
  )
}
