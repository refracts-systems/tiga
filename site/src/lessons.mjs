import { release } from "./library.mjs"

export const install = `npm install solid-tiga@${release} @solid-tiga/web@${release} solid-js@2 @solidjs/web@2 @solidjs/universal@2 three@0.187
npm install -D @solid-tiga/vite@${release} @solidjs/vite-plugin@3 vite@8`

export const lessons = {
  "/learn/": {
    summary: "Make a box, give it a material, then let a click move it.",
    experiment: "first",
    hint: "Click the block or use Move to update its position.",
    sections: [
      [
        "Install Tiga",
        'Start in a Vite project with an index.html that loads /src/main.jsx and contains a div with id="app". Keep the core renderer, web adapter and Vite plugin on the same version.',
        install,
      ],
      [
        "Compile JSX",
        "In vite.config.js, register the Tiga plugin. It sends ordinary HTML to the DOM renderer and scene tags to Tiga.",
        `import { defineConfig } from "vite"
import { tiga } from "@solid-tiga/vite"

export default defineConfig({ plugins: [tiga()] })`,
      ],
      [
        "Your first mesh",
        "Put this in src/main.jsx and run npx vite. The camera looks down the negative Z axis. A basic material stays visible without a light.",
        `import { createSignal } from "solid-js"
import { render } from "@solidjs/web"
import { Canvas } from "@solid-tiga/web"

function App() {
  const [x, setX] = createSignal(0)
  return (
    <Canvas fallback="webgl2">
      <mesh position={[x(), 0, 0]}
        onClick={() => setX(v => v === 1 ? 0 : 1)}>
        <boxGeometry />
        <meshBasicMaterial color="#0d4f7c" />
      </mesh>
    </Canvas>
  )
}
render(() => <App />, document.getElementById("app"))`,
      ],
      [
        "Size the canvas",
        "Canvas fills its parent. Give the host a height in your stylesheet. On browsers without WebGPU, this example can use WebGL 2.",
        "#app { height: 480px; }",
      ],
    ],
    next: "/learn/signals/",
  },
  "/learn/signals/": {
    summary: "A signal holds a value. Read it inside a prop and the binding follows it.",
    experiment: "signals",
    hint: "Raise the third slab. The first two positions are constant.",
    sections: [
      [
        "Follow the read",
        "The component body runs once. When lift changes, Solid updates the position binding that reads it. The renderer writes that position to the existing mesh.",
        `const [lift, setLift] = createSignal(0)

<mesh position={[1.6, lift(), 0]}>
  <boxGeometry args={[1, 2, 0.6]} />
  <meshBasicMaterial color="#74bfe8" />
</mesh>`,
      ],
      [
        "Write it twice",
        "Click Apply again after the scene settles. A second write of the same number leaves the frame counter unchanged in this demand scene.",
      ],
      [
        "Keep the read live",
        "Reading lift() at the top of a component captures the number once. Keep the read in JSX or a memo. If you modify a three.js object directly, call useThree().invalidate() after the edit.",
      ],
    ],
    next: "/learn/disposal/",
  },
  "/learn/disposal/": {
    summary: "Removing a mesh also releases the geometry and material Tiga created for it.",
    experiment: "disposal",
    hint: "Remove the third slab. The counters listen for three.js disposal events.",
    sections: [
      [
        "Who owns it?",
        "Tiga owns the geometry and material declared as child elements. A primitive wraps an existing object, so its creator keeps responsibility for it.",
        `<Show when={visible()}>
  <mesh>
    <boxGeometry />
    <meshBasicMaterial color="#74bfe8" />
  </mesh>
</Show>`,
      ],
      [
        "Wait one microtask",
        "Tiga waits until the current turn ends before freeing a removed node. This lets a mesh move to another parent in the same turn without losing its resources.",
      ],
      [
        "Share a texture",
        "Use useResource(cache, key) from solid-tiga/resource to hold a shared value for the lifetime of its owner. The cache disposes the value one microtask after the last reference goes away.",
      ],
    ],
    next: "/reference/use-frame/",
  },
  "/learn/upgrading/": {
    summary:
      "Move all installed Tiga packages together. Check how your app handles pointer movement.",
    experiment: "moves",
    hint: "Compare one simulated stroke across four frames, with eight moves per frame.",
    sections: [
      [
        "Upgrade together",
        "Update the packages your app already uses in one install. The example assumes you use all four.",
        `npm install solid-tiga@${release} @solid-tiga/web@${release} @solid-tiga/vite@${release} @solid-tiga/test@${release}`,
      ],
      [
        "One move per pointer",
        "Canvas delivers the last waiting move of each pointer at the start of the frame. A down, up, leave or wheel also flushes pending moves first. For a hover or a drag, use event.x and event.y.",
      ],
      [
        "Keep every sample",
        "Drawing and gesture handlers can read event.coalesced in order. For touch drawing, set touch-action: none on the canvas instead of calling preventDefault on an event that has already finished.",
        `onPointerMove={event => {
  for (const { x, y } of event.coalesced) {
    stroke.push([x, y])
  }
}}`,
      ],
      [
        "The first visible frame on WebGPU",
        "On WebGPU, Canvas prepares the first frame's shaders with compileAsync(). The first useFrame call belongs to the frame that appears. No configuration is needed. WebGL 2, shadow maps and objects added later still compile when drawn.",
      ],
    ],
    next: "/reference/use-uniform/",
  },
  "/reference/use-frame/": {
    signature: "(callback, options?)",
    summary: "Run a callback during a frame while its component is mounted.",
    experiment: "frames",
    hint: "Run the lift. When it reaches the top the demand loop can rest.",
    sections: [
      [
        "The callback",
        "Import useFrame from solid-tiga. Call it in a component under Canvas or renderTest(). A callback receives delta and time in seconds, and frame as a count.",
        `useFrame(({ delta }) => {
  setLift(y => Math.min(1.5, y + delta))
}, { running: () => lift() < 1.5 })`,
      ],
      [
        "Pick a phase",
        "The order is input, fixed, update, late, render. A signal write reaches three.js before the next phase starts. Move the slab in update, then follow it with the camera in late. A render callback replaces the default draw.",
      ],
      [
        "Let the canvas rest",
        "The first delta is zero. Set running to pause when you reach a target. Use autoInvalidate: false for an observer that should never ask for another frame.",
      ],
      [
        "Find the cause",
        "Use the trace listener to see why a frame drew. Return the unsubscribe function to Solid's cleanup hook.",
        `const three = useThree()
onCleanup(three.loop.trace(frame => {
  console.log(frame.requests)
}))`,
      ],
    ],
    next: "/reference/use-uniform/",
  },
  "/reference/use-uniform/": {
    signature: "(source, options?)",
    summary:
      "Bind a Solid signal to a shader uniform. The material keeps the same shader when only the value changes.",
    experiment: "uniform",
    hint: "Drag the slider to mix the two colors on the third slab.",
    sections: [
      [
        "Build once",
        "Create the graph inside a component under Canvas. Pass the signal accessor to useUniform. Its return value is a TSL uniform node.",
        `import { createSignal } from "solid-js"
import { T } from "solid-tiga"
import { useUniform } from "solid-tiga/tsl"
import { color, mix } from "three/tsl"
import { MeshBasicNodeMaterial } from "three/webgpu"

function Ice() {
  const [heat, setHeat] = createSignal(0)
  const level = useUniform(heat, { name: "heat" })
  const surface = mix(color("#0d4f7c"), color("#ffae52"), level)
  return (
    <mesh onClick={() => setHeat(v => 1 - v)}>
      <boxGeometry />
      <T is={MeshBasicNodeMaterial} colorNode={surface} />
    </mesh>
  )
}`,
      ],
      [
        "Name and type",
        "The optional name identifies the uniform in traces and the development inspector. The first value determines its type unless you specify one. A later undefined keeps the previous value.",
      ],
      [
        "TIGA_E023",
        "A number cannot become a color after the graph is built. Keep a stable source type, or give the uniform an explicit type when the value could be ambiguous.",
        'const tint = useUniform(source, { type: "color" })',
      ],
      [
        "Animate a shader",
        "Import time or deltaTime from solid-tiga/tsl. In demand mode, a visible material that reads these nodes requests the next frame. When it leaves the scene the loop can rest.",
      ],
    ],
    next: "/reference/compute/",
  },
  "/reference/compute/": {
    summary:
      "Keep particle data on the GPU. A compute pass updates the same buffer the drawing shader reads.",
    experiment: "compute",
    hint: "Start or pause 20,000 particles. This example requires WebGPU.",
    sections: [
      [
        "Allocate storage",
        "useStorage allocates a storage buffer and ties it to the component lifetime. Call it in a scene component. Three floats hold a position.",
        `const positions = useStorage(20_000, "vec3")`,
      ],
      [
        "Schedule work",
        "Pass a builder to useCompute. Use once for setup and a frame phase for repeated work. The running accessor pauses the pass. Tiga releases its buffers and pipelines when the owning component unmounts.",
        `useCompute(() => seed(positions).compute(count), { once: true })
useCompute(() => step(positions).compute(count), {
  phase: "fixed", running: playing
})`,
      ],
      [
        "TIGA_E024",
        "Compute requires WebGPU. Read the backend in Canvas onCreated before mounting the component. On WebGL 2, show a still preview or a different example.",
      ],
      [
        "TIGA_E025",
        "The builder must return a compute node. Check that the function returns the result of .compute(count).",
      ],
    ],
    next: "/demos/",
  },
  "/demos/winter/": {
    summary:
      "Open the landing scene, explore the Blender geometry and read the code that connects a Solid signal to the lights.",
    sections: [
      [
        "The model",
        "The chalet, firelight, firs, foothills, snowfield and summits share one binary glTF. The Blender source uses Y-up coordinates and converts them to Z-up before export.",
      ],
      [
        "The forest",
        "Branches spiral up each trunk. Crossed sprays overlap under a curved strip of snow on the closest boughs. The texture also holds four snow profiles and four distant silhouettes. The shader fades edge-on sprays and adds blue haze with distance.",
      ],
      [
        "Rock and snow",
        "The mountain mesh and texture share a height profile. The texture generator leaves steep faces bare and collects snow in sheltered gullies. It bakes the moonlight and valley mist into one map that both Blender and the browser read. Near the camera, the ground mesh gains extra triangles around each boot print so its rim keeps its shape as the camera moves.",
      ],
      [
        "Material detail",
        "The Lygia bake packs wind ripples, ice crystals and wood fibres into the red, green and blue channels of one tile. In the shader, sample it in world space for the snow and along each board for the grain. The change in height across adjacent pixels tilts the snow normal toward or away from the light.",
      ],
      [
        "The light",
        "The windows, lanterns and reflected light on the snow share one reactive uniform. An overhead Cycles render records the shadows cast by the porch and lanterns. Sampling it in world space keeps the shadows in place when the camera moves. The aurora and snowfall use separate canvas layers.",
      ],
      [
        "Photographic effects",
        "The camera pass extracts bright warm pixels and spreads their light with a Gaussian kernel from postprocessing. A 3D lookup texture rolls off the highlights so the window frames remain distinct. The effect runs on the 3D layer, leaving the text and controls sharp.",
      ],
      [
        "The camera",
        "The still and live camera share a crop so the roof stays in place as the model loads. A damped spring eases the camera sideways with the mouse. Nearby trees move farther than the mountains. Scrolling brings the camera slightly closer. Touch gestures only scroll, and reduced motion starts the scene paused.",
      ],
    ],
    next: "/reference/use-uniform/",
  },
}

export const samples = Array.from({ length: 33 }, (_, i) => [
  i,
  53 + 32 * Math.cos(i * 0.51) + 11 * Math.sin(i * 0.96),
])
export function stroke(mode) {
  const legacy = mode === "old"
  const points = mode === "last" ? samples.filter(([i]) => i % 8 === 0) : samples
  return { points, calls: legacy ? 32 : 4, kept: points.length - 1 }
}
