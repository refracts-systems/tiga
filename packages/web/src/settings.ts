import { createRenderEffect } from "solid-js"
import {
  applyProps,
  createFrameLoop,
  createTigaState,
  type Dpr,
  type FrameLoop,
  type FrameLoopMode,
  type TigaStateController,
} from "solid-tiga"
import {
  ACESFilmicToneMapping,
  BasicShadowMap,
  Color,
  LinearSRGBColorSpace,
  NoToneMapping,
  OrthographicCamera,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  VSMShadowMap,
  type Camera,
  type ColorRepresentation,
  type Material,
  type ShadowMapType,
} from "three"
import { WebGPURenderer, type WebGPURendererParameters } from "three/webgpu"

// <Canvas>'s props, applied to the scene, the camera, the loop and the
// renderer, without the DOM, so tests drive them in Node. Every prop is read
// in a render effect, never with untrack() at start-up, so a prop can come
// from a signal or a Solid 2 async memo: `shadows={settings().shadows}` waits
// for the fetch like any other async read, then applies.

/** What `gl` as a factory receives, as in R3F: the canvas and Tiga's renderer defaults. */
export interface RendererDefaults {
  canvas: HTMLCanvasElement
  antialias: boolean
  alpha: boolean
  powerPreference: GPUPowerPreference
  /** Set when `fallback="webgl2"` stepped in: build on three's WebGL 2 backend. */
  forceWebGL?: boolean
}

/** Builds the renderer. May return a promise, and may call init() itself (R3F's WebGPU recipe). */
export type RendererFactory = (
  defaults: RendererDefaults,
) => WebGPURenderer | Promise<WebGPURenderer>

/** Constructor parameters, plus renderer properties such as `toneMapping`, kept in sync after it is built. */
export type GlProps = Partial<WebGPURendererParameters> &
  Partial<Pick<WebGPURenderer, "toneMapping" | "toneMappingExposure" | "outputColorSpace">>

/**
 * Props for the camera <Canvas> makes, as in R3F: `{ position: [0, 2, 5], fov: 60 }`.
 * Setting `aspect` or a frustum side marks the camera `manual`, so resizes leave it alone.
 */
export type CameraProps = Record<string, unknown> & { manual?: boolean }

/**
 * `true` (PCF), `"basic"`, `"percentage"`, `"soft"` or `"variance"`, or fields for
 * `renderer.shadowMap`. WebGPU has no PCFSoftShadowMap, so `"soft"` and `true` use PCF.
 */
export type ShadowsProp =
  | boolean
  | "basic"
  | "percentage"
  | "soft"
  | "variance"
  | { type?: ShadowMapType; enabled?: boolean; transmitted?: boolean }

/** The props of <Canvas> that are not about the DOM element. All of them may change. */
export interface CanvasSettingsProps {
  /** A camera you made, or props for the one <Canvas> makes. Swapping cameras is fine. */
  camera?: Camera | CameraProps | undefined
  /** The camera <Canvas> makes is orthographic. Changing it swaps the camera. */
  orthographic?: boolean | undefined
  background?: ColorRepresentation | undefined
  /** Default `"demand"`: a frame runs when something changed or a useFrame is mounted. */
  frameloop?: FrameLoopMode | undefined
  /** Default `[1, 2]`. */
  dpr?: Dpr | undefined
  /** Default off. Changing it recompiles the scene's materials once. */
  shadows?: ShadowsProp | undefined
  flat?: boolean | undefined
  linear?: boolean | undefined
  /**
   * Constructor parameters are used when the renderer is built; renderer
   * properties (`toneMappingExposure`) follow changes. A factory runs once.
   */
  gl?: GlProps | RendererFactory | undefined
}

export interface CanvasSettings {
  scene: Scene
  loop: FrameLoop
  tiga: TigaStateController
  /** The current camera. */
  camera: () => Camera
  /** Builds the renderer from the latest `gl`. */
  createRenderer: RendererFactory
  /** Apply every setting to a renderer that has just been built. */
  attach(renderer: WebGPURenderer): void
  /** The renderer went away. */
  detach(): void
  /**
   * The device pixel ratio changed (browser zoom, a move to another screen):
   * work out the `dpr` prop against it again. A ratio that changes resizes
   * the renderer and asks for a frame.
   */
  deviceDprChanged(): void
}

const isCamera = (value: unknown): value is Camera =>
  typeof value === "object" && value !== null && (value as Camera).isCamera === true

const isOrthographic = (camera: Camera): boolean =>
  (camera as Camera & { isOrthographicCamera?: boolean }).isOrthographicCamera === true

// R3F's defaults: fov 75, near 0.1, far 1000, z = 5, looking at the origin.
// The aspect and an orthographic frustum come from the first resize.
function defaultCamera(orthographic: boolean): Camera {
  const camera = orthographic
    ? new OrthographicCamera(0, 0, 0, 0, 0.1, 1000)
    : new PerspectiveCamera(75, 1, 0.1, 1000)
  camera.position.z = 5
  camera.lookAt(0, 0, 0)
  return camera
}

const shadowTypes: Record<"basic" | "percentage" | "soft" | "variance", ShadowMapType> = {
  basic: BasicShadowMap,
  percentage: PCFShadowMap,
  // WebGPURenderer removed PCFSoftShadowMap and warns about it.
  soft: PCFShadowMap,
  variance: VSMShadowMap,
}

/** Set the renderer's shadow map. Returns whether materials must recompile. */
export function applyShadows(renderer: WebGPURenderer, shadows: ShadowsProp | undefined): boolean {
  const map = renderer.shadowMap
  const before = [map.enabled, map.type, map.transmitted] as const
  map.enabled = Boolean(shadows)
  if (typeof shadows === "object") Object.assign(map, shadows)
  else if (shadows) map.type = shadowTypes[shadows === true ? "percentage" : shadows]
  return before[0] !== map.enabled || before[1] !== map.type || before[2] !== map.transmitted
}

/** three's node materials build their shadow code once: rebuild them after a shadow change. */
function recompile(scene: Scene): void {
  scene.traverse((object) => {
    const material = (object as { material?: Material | Material[] }).material
    for (const each of Array.isArray(material) ? material : material ? [material] : []) {
      each.needsUpdate = true
    }
  })
}

/** The CSS background for a canvas's `background` prop, in sRGB. */
export function backgroundStyle(background: ColorRepresentation | undefined): string {
  return background === undefined ? "" : new Color(background).getStyle()
}

/**
 * Apply <Canvas>'s props. Call in a component body: it creates render effects.
 * For platform packages and tests.
 */
export function createCanvasSettings(
  props: CanvasSettingsProps,
  options: { deviceDpr?: () => number } = {},
): CanvasSettings {
  const scene = new Scene()
  const loop = createFrameLoop()
  let renderer: WebGPURenderer | undefined

  // A default camera exists from the start; a camera prop replaces it once
  // its effect runs, which for an async prop is when the value arrives.
  let own = defaultCamera(false)
  let current: Camera = own
  const camera = (): Camera => current

  const tiga = createTigaState({
    scene,
    camera,
    loop,
    renderer: () => renderer,
    dpr: () => props.dpr ?? [1, 2],
    ...(options.deviceDpr ? { deviceDpr: options.deviceDpr } : {}),
  })

  createRenderEffect(
    () => props.frameloop ?? "demand",
    (mode) => {
      loop.mode = mode
    },
  )

  // `background` is the canvas's CSS background, under a transparent clear
  // (see backgroundStyle). WebGPU tone maps everything it draws, a cleared
  // scene.background too: ACES turned #14161c into near black, while R3F's
  // WebGL clear shows the colour as given. Only an opaque renderer
  // (`gl={{ alpha: false }}`) gets scene.background, tone mapped.
  let background: ColorRepresentation | undefined
  let ownBackground: Color | null = null
  const applyBackground = (): void => {
    const next =
      renderer?.alpha === false && background !== undefined ? new Color(background) : null
    // A child's <color attach="background"> is not ours to clear.
    if (scene.background === ownBackground) scene.background = next
    ownBackground = next
    loop.invalidate(1, { kind: "invalidate", source: "background" })
  }
  createRenderEffect(
    () => props.background,
    (value) => {
      background = value
      applyBackground()
    },
  )

  createRenderEffect(
    () => [props.camera, props.orthographic ?? false] as const,
    ([option, orthographic]) => {
      if (isCamera(option)) {
        current = option
      } else {
        if (isOrthographic(own) !== orthographic) own = defaultCamera(orthographic)
        if (option) {
          applyProps(own, option)
          if (["aspect", "left", "right", "top", "bottom"].some((key) => key in option)) {
            ;(own as Camera & { manual?: boolean }).manual = true
          }
          ;(own as PerspectiveCamera).updateProjectionMatrix()
        }
        current = own
      }
      // startCanvas() sees the new camera on the next frame and resizes it.
      loop.invalidate(1, { kind: "invalidate", source: "camera" })
    },
  )

  // The state follows the prop; this keeps it for when only the device changes.
  let wanted: Dpr = [1, 2]
  createRenderEffect(
    (): Dpr => props.dpr ?? [1, 2],
    (dpr) => {
      wanted = dpr
    },
  )

  // gl, flat and linear decide the colors. Tone mapping or a color space given
  // in gl wins over flat and linear, as in R3F.
  let gl: GlProps | RendererFactory | undefined
  let flat = false
  let linear = false
  const glProps = (): GlProps | undefined => (typeof gl === "function" ? undefined : gl)
  const applyRenderer = (target: WebGPURenderer): void => {
    const given = glProps()
    if (given) {
      applyProps(target, Object.fromEntries(Object.entries(given).filter(([key]) => key in target)))
    }
    if (given?.toneMapping === undefined) {
      target.toneMapping = flat ? NoToneMapping : ACESFilmicToneMapping
    }
    if (given?.outputColorSpace === undefined) {
      target.outputColorSpace = linear ? LinearSRGBColorSpace : SRGBColorSpace
    }
  }
  createRenderEffect(
    () => [props.gl, props.flat ?? false, props.linear ?? false] as const,
    ([nextGl, nextFlat, nextLinear]) => {
      gl = nextGl
      flat = nextFlat
      linear = nextLinear
      if (renderer) {
        applyRenderer(renderer)
        loop.invalidate(1, { kind: "invalidate", source: "flat/linear" })
      }
    },
  )

  let shadows: ShadowsProp | undefined
  createRenderEffect(
    () => props.shadows,
    (next) => {
      shadows = next
      if (renderer && applyShadows(renderer, next)) {
        recompile(scene)
        loop.invalidate(1, { kind: "invalidate", source: "shadows" })
      }
    },
  )

  return {
    scene,
    loop,
    tiga,
    camera,
    deviceDprChanged: () => tiga.state.setDpr(wanted),
    createRenderer: (defaults) =>
      typeof gl === "function" ? gl(defaults) : new WebGPURenderer({ ...defaults, ...gl }),
    attach(target) {
      renderer = target
      applyRenderer(target)
      // Nothing has compiled against this renderer yet.
      applyShadows(target, shadows)
      applyBackground()
    },
    detach() {
      renderer = undefined
    },
  }
}
