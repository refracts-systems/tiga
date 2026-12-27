import {
  Loading,
  createComponent,
  createRenderEffect,
  createSignal,
  onCleanup,
  onSettled,
} from "solid-js"
import { render, withTiga, observeRootFor, rootOf } from "solid-tiga"
import {
  Canvas,
  backgroundStyle,
  createCanvasSettings,
  createWebAdapter,
  startCanvas,
  storageGpuResetLog,
  watchDeviceDpr,
} from "@solid-tiga/web"

// See docs/troubleshooting.md. This driver can pass requestAdapter and init,
// then hang on the first WebGPU submission. Do not submit a test frame.
const badDriver = (info) => info?.vendor === "amd" && info.architecture === "gcn-5"
const findAdapter = () =>
  navigator.gpu?.requestAdapter({ powerPreference: "high-performance" }).catch(() => null)

export async function siteCanvas() {
  const adapter = await findAdapter()
  return badDriver(adapter?.info) ? WebGLCanvas : Canvas
}

/** Whether siteCanvas() will draw with WebGPU, for the examples that need it. */
export async function hasWebGPU() {
  const adapter = await findAdapter()
  return Boolean(adapter) && !badDriver(adapter.info)
}

// Scope the choice to this surface. Keep Tiga's device-loss and reset guards.
function WebGLCanvas(props) {
  const canvas = document.createElement("canvas")
  canvas.style.cssText = "display:block;width:100%;height:100%"
  createRenderEffect(
    () => props.background,
    (color) => {
      canvas.style.background = backgroundStyle(color)
    },
  )
  const settings = createCanvasSettings(props, { deviceDpr: () => window.devicePixelRatio })
  const { scene, loop, tiga } = settings
  const root = rootOf(scene)
  onCleanup(observeRootFor(root, loop))
  render(
    withTiga(tiga.state, () =>
      // As <Canvas> does: a file that loads must not hold back the page.
      createComponent(Loading, {
        get fallback() {
          return props.loading
        },
        get children() {
          return props.children
        },
      }),
    ),
    root,
  )
  const [failed, setFailed] = createSignal()
  onSettled(() => {
    const stop = startCanvas({
      canvas,
      adapter: createWebAdapter(canvas),
      gpu: undefined,
      fallback: "webgl2",
      scene,
      loop,
      state: tiga,
      camera: settings.camera,
      createRenderer: settings.createRenderer,
      size: () => ({ width: canvas.clientWidth, height: canvas.clientHeight, dpr: tiga.dpr() }),
      resetLog: storageGpuResetLog(),
      onCreated(state) {
        settings.attach(state.renderer)
        props.onCreated?.(state)
      },
      onError(error) {
        settings.detach()
        setFailed(error)
      },
    })
    const unwatch = watchDeviceDpr(() => settings.deviceDprChanged())
    return () => {
      unwatch()
      stop()
    }
  })
  return () => {
    const failure = failed()
    if (failure) throw failure
    return canvas
  }
}
