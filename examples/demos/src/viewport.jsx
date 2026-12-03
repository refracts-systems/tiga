// A local stand-in for <Canvas>, which lands in Phase 2. It is app code, not a
// Tiga API: a <canvas>, three's WebGPURenderer, a scene and a camera, and a
// requestAnimationFrame loop that flushes Solid and draws every frame.
//
// The children are Tiga JSX. They are read inside render(), so Tiga builds them
// under its own root. Solid 2 roots belong to the owner that creates them, so
// unmounting this component unmounts the scene and Tiga disposes what it made.
// render() runs in the component body: onSettled may not create reactive roots.
import { createSignal, flush, onSettled } from "solid-js"
import { createWebAdapter } from "@solid-tiga/web"
import { render, rootOf } from "solid-tiga"
import { Color, DirectionalLight, HemisphereLight, PerspectiveCamera, Scene } from "three"
import { WebGPURenderer } from "three/webgpu"

const noop = () => {}
const sameCounts = (a, b) => a.geometries === b.geometries && a.textures === b.textures

export function Viewport(props) {
  const [gpu, setGpu] = createSignal({ geometries: 0, textures: 0 }, { equals: sameCounts })
  const [failure, setFailure] = createSignal("")

  const canvas = <canvas aria-label={props.label} />
  const scene = new Scene()
  scene.background = new Color("#14161c")
  // The lights belong to the app, not to a demo, so they stay out of the counters' story.
  const sun = new DirectionalLight("#ffffff", 2.5)
  sun.position.set(3, 5, 4)
  scene.add(sun, new HemisphereLight("#cfd8ff", "#202020", 1))
  const camera = new PerspectiveCamera(45, 1, 0.1, 100)
  camera.position.set(0, 1.5, 9)
  camera.lookAt(0, 0, 0)

  // render() makes a Solid root owned by this component, so unmounting the
  // Viewport unmounts the scene too.
  render(() => props.children, rootOf(scene))

  onSettled(() => {
    const adapter = createWebAdapter(canvas)
    let renderer
    let alive = true
    let stopFrame = noop
    let stopResize = noop

    const resize = () => {
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      if (!renderer || width === 0 || height === 0) return
      renderer.setPixelRatio(globalThis.devicePixelRatio ?? 1)
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    }

    const frame = () => {
      flush()
      renderer.render(scene, camera)
      const { geometries, textures } = renderer.info.memory
      setGpu({ geometries, textures })
      stopFrame = adapter.requestFrame(frame)
    }

    const start = async () => {
      // Ask first: without an adapter three would fall back to WebGL, and these
      // demos are here to show WebGPU.
      if (!("gpu" in navigator))
        throw new Error("This browser has no WebGPU: navigator.gpu is missing.")
      if (!(await navigator.gpu.requestAdapter())) {
        throw new Error("WebGPU is present but gave no adapter: the GPU is blocked or unavailable.")
      }
      const next = new WebGPURenderer({ canvas, antialias: true })
      await next.init()
      if (!next.backend.isWebGPUBackend) {
        throw new Error("three fell back to WebGL: this browser has no WebGPU adapter.")
      }
      if (!alive) return next.dispose()
      renderer = next
      // A driver reset (Windows TDR) loses the device and the canvas goes blank.
      // Stop drawing and say so instead of failing silently.
      next.onDeviceLost = (info) => {
        stopFrame()
        setFailure(
          `The GPU device was lost (${info.reason ?? "unknown"}): ${info.message}. Reload the page.`,
        )
      }
      stopResize = adapter.onResize(resize)
      resize()
      frame()
    }
    start().catch((error) => setFailure(error instanceof Error ? error.message : String(error)))

    return () => {
      alive = false
      stopFrame()
      stopResize()
      renderer?.dispose()
    }
  })

  return (
    <figure class="viewport">
      {canvas}
      <figcaption>
        <span>
          geometries <b data-testid="geometries">{gpu().geometries}</b>
        </span>
        <span>
          textures <b data-testid="textures">{gpu().textures}</b>
        </span>
        {failure() ? <strong class="failure">{failure()}</strong> : null}
      </figcaption>
    </figure>
  )
}
