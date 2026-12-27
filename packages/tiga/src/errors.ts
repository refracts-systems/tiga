// Every error Tiga throws carries a stable code, a message that names the
// thing that went wrong, and the fix. Agents and people search by the code;
// docs/errors.md has one section per code. Codes are never reused.

export interface ErrorInfo {
  /** What went wrong, with the offending value filled in. */
  message: string
  /** What to change. One sentence. */
  fix: string
}

export type ErrorCode =
  | "TIGA_E001"
  | "TIGA_E002"
  | "TIGA_E003"
  | "TIGA_E004"
  | "TIGA_E005"
  | "TIGA_E006"
  | "TIGA_E007"
  | "TIGA_E008"
  | "TIGA_E009"
  | "TIGA_E010"
  | "TIGA_E011"
  | "TIGA_E012"
  | "TIGA_E013"
  | "TIGA_E014"
  | "TIGA_E015"
  | "TIGA_E016"
  | "TIGA_E017"
  | "TIGA_E018"
  | "TIGA_E019"
  | "TIGA_E020"
  | "TIGA_E021"
  | "TIGA_E022"
  | "TIGA_E023"
  | "TIGA_E024"
  | "TIGA_E025"
  | "TIGA_E026"

export const errors: Record<ErrorCode, (detail: string) => ErrorInfo> = {
  TIGA_E001: (tag) => ({
    message: `<${tag}> is not in the catalogue`,
    fix: "Use a tag from the catalogue, or register the class with extend({ ClassName }) before rendering.",
  }),
  TIGA_E002: (pair) => ({
    message: `${pair} cannot be nested without an attach prop`,
    fix: 'Only Object3D children go into Object3D parents. Add attach="propertyName" to the child.',
  }),
  TIGA_E003: (what) => ({
    message: `the renderer was given ${what}, which it did not create`,
    fix: "Pass JSX elements compiled for Tiga, or wrap a three object with rootOf().",
  }),
  TIGA_E004: (what) => ({
    message: `render() needs an Object3D root, got ${what}`,
    fix: "Wrap a THREE.Scene or THREE.Object3D with rootOf() and pass that.",
  }),
  TIGA_E005: (feature) => ({
    message: `this platform adapter does not provide ${feature}`,
    fix: "Use an adapter that provides it, such as @solid-tiga/web in a browser.",
  }),
  TIGA_E006: (option) => ({
    message: `@solid-tiga/vite does not support the ${option} option yet`,
    fix: "Remove it. Tiga compiles for the client only until server rendering lands; build server-rendered pages with @solidjs/vite-plugin directly.",
  }),
  TIGA_E007: (reason) => ({
    message: `renderTest() found no WebGPU adapter: ${reason}`,
    fix: "Install the webgpu package next to @solid-tiga/test. On Linux without a GPU, install a Vulkan driver: apt install mesa-vulkan-drivers.",
  }),
  TIGA_E008: (prop) => ({
    message: `${prop} is not a value its set() can use`,
    fix: "Pass one number per set() argument (position={[x, y, z]}), one number for every axis (scale={2}), or a color three knows: a CSS name, a hex string or number, or rgb()/hsl().",
  }),
  TIGA_E009: (reason) => ({
    message: `<Canvas> found no WebGPU: ${reason}`,
    fix: "Open the page in a browser with WebGPU and check chrome://gpu. On a laptop with two GPUs, give the browser the high-performance GPU in the OS graphics settings.",
  }),
  TIGA_E010: (reason) => ({
    message: `the GPU device was lost: ${reason}`,
    fix: "Remount the <Canvas> (wrap it in <Errored> and call reset) or reload the page. If it repeats, the driver is resetting: see docs/troubleshooting.md.",
  }),
  TIGA_E011: (hook) => ({
    message: `${hook} was called outside a <Canvas>`,
    fix: "Call it while setting up a component rendered inside <Canvas> or renderTest(), not in an event handler, effect or timer.",
  }),
  TIGA_E012: (where) => ({
    message: `${where}, so the attach path has nowhere to go`,
    fix: 'Name properties that exist on the parent: attach="material.map", or attach="material-0" for an array. Mount the child after the object that holds the property.',
  }),
  TIGA_E013: (prop) => ({
    message: `${prop} is not an object <primitive> can show`,
    fix: "Pass a three object you created or loaded: <primitive object={gltf.scene} />. While it loads, pass undefined or null, which shows nothing.",
  }),
  TIGA_E014: (call) => ({
    message: `${call} is not a class`,
    fix: "Pass constructors by name: extend({ OrbitControls }), not an instance or an import that failed.",
  }),
  TIGA_E015: (what) => ({
    message: `<Canvas> did not start: the GPU ${what}, and starting again may hang it`,
    fix: "Give the browser the high-performance GPU in the OS graphics settings (docs/troubleshooting.md), then call clearGpuResets() from @solid-tiga/web and retry. The record expires after an hour.",
  }),
  TIGA_E016: (what) => ({
    message: what,
    fix: "Check the URL and that the server sends the file (open it in the browser). Inside <Errored>, call reset to load it again.",
  }),
  TIGA_E017: (what) => ({
    message: `dispose() threw while Tiga released a removed subtree: ${what}`,
    fix: "The rest of the subtree was still released. If the object needs setup before it can be disposed (OrbitControls needs connect()), do that setup, or report the bug to the class's library.",
  }),
  TIGA_E018: (where) => ({
    message: `cannot set pierced prop ${where}`,
    fix: "Name a path that exists on the object (position-x, material-color). Mount a child material before material-color, or use a whole prop such as position={[x, y, z]}.",
  }),
  // Reserved: never reuse. Was briefly used by createInstances(); helpers wait for Phase 7.
  TIGA_E019: (what) => ({
    message: what,
    fix: "This code is reserved and unused in 0.1. Report a bug if you see it.",
  }),
  TIGA_E020: (what) => ({
    message: what,
    fix: "Remove one of the after/before names so the callbacks in that phase have an order, or split them across phases.",
  }),
  TIGA_E021: (what) => ({
    message: what,
    fix: "Give the plugin's prop another name. Tiga reserves args, attach, dispose, ref, children, object and the event handler names, and each prop has one owner under a <Plugins>.",
  }),
  TIGA_E022: (root) => ({
    message: `tiga({ devtools: true }) needs @solidjs/start-devtools, and the package.json above ${root} doesn't list it`,
    fix: "Install it as a dev dependency (pnpm add -D @solidjs/start-devtools), or drop devtools: true to mount the dock only when package.json lists it.",
  }),
  TIGA_E023: (uniform) => ({
    message: `${uniform} is not a value of the uniform's type`,
    fix: 'A uniform keeps the type of its first value. Give values of that type, with one number per axis, or name the type: useUniform(source, "vec3"). undefined has no type, so a source that starts with it needs one.',
  }),
  TIGA_E024: (where) => ({
    message: `${where} needs WebGPU, and this canvas draws with WebGL 2`,
    fix: 'Mount it only on WebGPU: set a signal in <Canvas onCreated={(state) => setGpu(state.backend === "webgpu")}> and wrap it in <Show when={gpu()}>. Or drop fallback="webgl2", and <Canvas> throws TIGA_E009 instead.',
  }),
  TIGA_E025: (got) => ({
    message: `${got}, not a compute node`,
    fix: "Return Fn(() => { ... })().compute(count) from the function you give useCompute().",
  }),
  TIGA_E026: (got) => ({
    message: `the gl prop of <Canvas> made ${got}, not a WebGPURenderer`,
    fix: 'Return a WebGPURenderer from three/webgpu: gl={(defaults) => new WebGPURenderer(defaults)}. For browsers without WebGPU, add fallback="webgl2": the same renderer then draws with WebGL 2.',
  }),
}

export class TigaError extends Error {
  readonly code: ErrorCode
  readonly fix: string
  /** A guess at the intended value, such as the nearest catalogue tag. */
  readonly hint?: string

  constructor(code: ErrorCode, detail: string, hint?: string) {
    const info = errors[code](detail)
    const guess = hint ? ` ${hint}` : ""
    super(
      `${code}: ${info.message}.${guess} Fix: ${info.fix} See docs/errors.md#${code.toLowerCase()}`,
    )
    this.name = "TigaError"
    this.code = code
    this.fix = info.fix
    if (hint) this.hint = hint
  }
}
