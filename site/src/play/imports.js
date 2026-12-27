/** What code in the editor can import. Each is loaded when a file first asks for it. */
export const imports = {
  "solid-js": () => import("solid-js"),
  "@solidjs/web": () => import("@solidjs/web"),
  "solid-tiga": () => import("solid-tiga"),
  "solid-tiga/resource": () => import("solid-tiga/resource"),
  "solid-tiga/tsl": () => import("solid-tiga/tsl"),
  // The guarded canvas of this site: it keeps a bad driver off WebGPU.
  "@solid-tiga/web": () => import("../stage/canvas.jsx"),
  three: () => import("three"),
  "three/tsl": () => import("three/tsl"),
  "three/webgpu": () => import("three/webgpu"),
  "three/addons/controls/OrbitControls.js": () => import("three/addons/controls/OrbitControls.js"),
  "three/addons/loaders/GLTFLoader.js": () => import("three/addons/loaders/GLTFLoader.js"),
  typegpu: () => import("typegpu"),
  "@typegpu/three": () => import("@typegpu/three"),
  "@typegpu/kit": () => import("@typegpu/kit"),
  "@typegpu/noise": () => import("@typegpu/noise"),
}
