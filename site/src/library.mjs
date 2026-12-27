import { demos, groups as demoGroups } from "./demos.mjs"

export const release = "0.3.2"

export const site = "https://solid-tiga.xyz"

/** Where a page is as Markdown, for coding agents: llmstxt.org asks for this name. */
export const markdownOf = (href) => `${href}index.md`

export const source = `https://github.com/refracts-systems/tiga/blob/v${release}`

export const install = `npm install solid-tiga@${release} @solid-tiga/web@${release} solid-js@2 @solidjs/web@2 @solidjs/universal@2 three@0.187
npm install -D @solid-tiga/vite@${release} @solidjs/vite-plugin@3 vite@8`

// The header's package tabs. `core` is the npm package solid-tiga: the logo
// beside the tab already says that name.
export const tabs = [
  { id: "core", name: "solid-tiga", href: "/core/" },
  { id: "web", name: "@solid-tiga/web", href: "/web/" },
  { id: "editor", name: "@solid-tiga/web/editor", href: "/editor/" },
  { id: "test", name: "@solid-tiga/test", href: "/test/" },
  { id: "vite", name: "@solid-tiga/vite", href: "/vite/" },
]

/**
 * Every page: address, title, and what else a reader may search for, such as
 * error codes and symptoms. `group` is its column in the picker.
 */
const book = {
  learn: {
    "Getting started": [
      ["/learn/", "Introduction", "what is tiga why solid three.js when not to use"],
      [
        "/learn/installation/",
        "Installation",
        "install npm setup vite config canvas typescript tsconfig empty page height ERESOLVE",
      ],
      [
        "/learn/first-scene/",
        "Your first scene",
        "tutorial beginner mesh light click snow shadow lantern cabin",
      ],
    ],
    Basics: [
      [
        "/learn/signals/",
        "Signals and props",
        "reactivity createSignal position Show For value never changes TIGA_E008",
      ],
      [
        "/learn/elements/",
        "Elements and attach",
        "tags args attach group material geometry ref black mesh TIGA_E001 TIGA_E002",
      ],
      [
        "/learn/pointer-events/",
        "Pointer events",
        "click hover drag draw touch coalesced stopPropagation cursor capture",
      ],
      [
        "/learn/animation/",
        "Animation",
        "useFrame delta running easing pause reduced motion shakes",
      ],
      [
        "/learn/loading-files/",
        "Loading files",
        "gltf glb model texture image useLoader Loading Errored preload washed out TIGA_E016",
      ],
      ["/learn/disposal/", "Disposal", "remove memory leak dispose cleanup free GPU TIGA_E017"],
    ],
    "The canvas": [
      [
        "/learn/drawing-on-demand/",
        "Drawing on demand",
        "demand frameloop invalidate battery rest old frame does not update always",
      ],
      [
        "/learn/camera-and-size/",
        "Camera and size",
        "camera fov position lookAt orthographic zoom dpr resize blurry viewport",
      ],
      [
        "/learn/webgpu-and-webgl/",
        "WebGPU and WebGL 2",
        "fallback browser support backend safari firefox TIGA_E009 TIGA_E010 TIGA_E015",
      ],
    ],
    Shaders: [
      ["/learn/tsl/", "Shaders with TSL", "shader colorNode positionNode uniform TIGA_E023"],
      ["/learn/compute/", "Compute", "gpu particles storage buffer simulation TIGA_E024"],
      ["/learn/typegpu/", "TypeGPU", "typescript shader use gpu wgsl kit snowflake ice compute"],
    ],
    "Going further": [
      [
        "/learn/any-three-class/",
        "Any three class",
        "T extend orbit controls torus addons primitive TIGA_E013 TIGA_E014",
      ],
      [
        "/learn/thousands-of-objects/",
        "Thousands of objects",
        "instancing InstancedMesh performance slow many",
      ],
      ["/learn/portals/", "Portals", "createPortal parent container hand carry"],
      ["/learn/plugins/", "Plugins", "Plugins setup custom prop TIGA_E021"],
      ["/learn/testing/", "Testing a scene", "test vitest node pixel renderTest CI TIGA_E007"],
      [
        "/learn/devtools-and-editor/",
        "Devtools and editor",
        "editor drag inspector dock TIGA_E022",
      ],
      ["/learn/coding-agents/", "Coding agents", "mcp claude cursor llms.txt skill ai"],
    ],
    "Moving to Tiga": [
      [
        "/learn/from-r3f/",
        "From React Three Fiber",
        "r3f react port migrate drei Suspense useThree",
      ],
      [
        "/learn/upgrading/",
        "From 0.2 to 0.3",
        "version migration coalesced pointer events shaders",
      ],
    ],
    "When it breaks": [
      [
        "/learn/troubleshooting/",
        "Troubleshooting",
        "blank empty canvas crash driver reset freeze TDR webgl fallback old frame",
      ],
    ],
  },
  core: {
    Components: [
      ["/core/t/", "T", "is any class TIGA_E013"],
      ["/core/primitive/", "primitive", "object existing three TIGA_E014"],
      ["/core/plugins/", "Plugins", "TigaPlugin setup node changed TIGA_E021"],
    ],
    Elements: [
      ["/core/elements/", "JSX elements", "tags props args attach dispose ref catalogue mesh"],
      ["/core/events/", "Event props", "onClick onPointerMove onWheel event ray point coalesced"],
    ],
    Hooks: [
      [
        "/core/use-frame/",
        "useFrame",
        "delta animation loop phases running camera late why is my canvas still rendering TIGA_E011 TIGA_E020",
      ],
      [
        "/core/use-three/",
        "useThree",
        "camera renderer scene size viewport pointer clock invalidate setDpr backend TIGA_E011",
      ],
      ["/core/use-loader/", "useLoader", "texture gltf file preload clear retries TIGA_E016"],
      ["/core/use-graph/", "useGraph", "gltf nodes materials names buildGraph"],
      ["/core/use-resource/", "useResource", "shared texture cache key"],
    ],
    Shaders: [
      ["/core/use-uniform/", "useUniform", "tsl shaders avoid recompilation TIGA_E023"],
      [
        "/core/use-compute/",
        "useStorage and useCompute",
        "tsl gpu buffer storage TIGA_E024 TIGA_E025",
      ],
      ["/core/time/", "time and deltaTime", "tsl shader stands still clock"],
    ],
    Functions: [
      ["/core/extend/", "extend", "register tag class catalogue registerTag"],
      ["/core/create-portal/", "createPortal", "container parent"],
      ["/core/invalidate-on/", "invalidateOn", "orbit controls change demand"],
      ["/core/apply-props/", "applyProps", "set props object imperatively"],
      ["/core/create-resource-cache/", "createResourceCache", "share dispose refs stats"],
      ["/core/render/", "render and rootOf", "without canvas own scene unmount"],
    ],
    "Finding problems": [
      ["/core/create-inspector/", "createInspector", "scene tree json devtools preview"],
      ["/core/watch-leaks/", "watchLeaks", "memory leak dispose geometry"],
      [
        "/core/watch-wasted-frames/",
        "watchWastedFrames",
        "never rests battery describeReason trace keptAwakeBy",
      ],
    ],
    "When it breaks": [["/core/errors/", "Error codes", "TigaError errors"]],
  },
  web: {
    Components: [
      ["/web/canvas/", "Canvas", "dpr shadows frameloop flat linear gl background loading"],
    ],
    Functions: [
      [
        "/web/start-canvas/",
        "startCanvas",
        "createCanvasSettings createWebAdapter watchDeviceDpr without component",
      ],
      ["/web/clear-gpu-resets/", "clearGpuResets", "retry crash driver TIGA_E015"],
    ],
  },
  editor: {
    Components: [
      ["/editor/editor/", "Editor", "drag transform gizmo write source file commit preview"],
    ],
  },
  test: {
    Functions: [
      ["/test/render-test/", "renderTest", "pixel click advance snapshot gpu dawn node TIGA_E007"],
      ["/test/create-test-adapter/", "createTestAdapter", "fake time pointer adapter"],
    ],
  },
  vite: {
    Functions: [
      ["/vite/tiga/", "tiga", "plugin options domTags tigaTags editor mcp devtools TIGA_E006"],
      ["/vite/tiga-solid-options/", "tigaSolidOptions", "compiler options astro solid plugin"],
    ],
  },
}

const overview = {
  core: "The renderer: tags, hooks and functions.",
  web: "The canvas in the browser.",
  editor: "Move things in the browser, and your file changes.",
  test: "Draw a scene in Node, and read its pixels.",
  vite: "Page tags and scene tags in one file.",
}

/** `tab` is the header entry a page belongs to. */
export const pages = [
  ...Object.entries(book).flatMap(([tab, groups]) => [
    ...tabs
      .filter(({ id }) => id === tab)
      .map(({ href, name }) => ({
        href,
        title: tab,
        tab,
        summary: overview[tab],
        keywords: `${name} api reference package`,
      })),
    ...Object.entries(groups).flatMap(([group, entries]) =>
      entries.map(([href, title, keywords]) => ({ href, title, tab, group, keywords })),
    ),
  ]),
  {
    href: "/demos/",
    title: "Interactive demos",
    tab: "demos",
    summary: "Twelve scenes to play with. Open one to see how it works, and copy its code.",
    keywords: "examples gallery showcase",
  },
  ...demoGroups.flatMap((group) =>
    demos
      .filter((demo) => demo.group === group)
      .map(({ href, title, summary, level }) => ({
        href,
        title,
        tab: "demos",
        group,
        summary,
        keywords: `demo example ${level}`,
      })),
  ),
]

/** A page outside the docs: the logo opens it on a right click, and the footer links to it. */
export const brand = {
  href: "/brand/",
  title: "Brand",
  summary: "The logo, colours and type of solid-tiga, to download, and how to use them.",
  keywords: "logo mark svg png colours colors font geist press assets guidelines name",
}

/** The picture a shared link shows: the demo's own, or the winter scene. */
export function cardOf(href) {
  const demo = demos.find((d) => d.href === href && d.example)
  return `/cards/${demo ? demo.id : "winter"}.jpg`
}

/** The picker's columns for a tab: `[group, links]`. */
export function columns(tab) {
  const links = pages.filter((p) => p.tab === tab && p.group)
  return Object.entries(Object.groupBy(links, (link) => link.group))
}

export const tabName = (tab) => ({ learn: "Learn", demos: "Demos" })[tab] ?? tab

/** Addresses the site used before, and where each went. */
export const moved = {
  "/reference/": "/core/",
  "/reference/use-frame/": "/core/use-frame/",
  "/reference/use-uniform/": "/core/use-uniform/",
  "/reference/compute/": "/core/use-compute/",
  "/docs/": "/learn/",
  "/docs/getting-started/": "/learn/installation/",
  "/docs/r3f-port/": "/learn/from-r3f/",
  "/docs/migrating-0.3/": "/learn/upgrading/",
  "/docs/typegpu/": "/learn/typegpu/",
  "/docs/troubleshooting/": "/learn/troubleshooting/",
  "/docs/errors/": "/core/errors/",
  "/docs/roadmap/": `${source}/docs/roadmap.md`,
  "/docs/releasing/": `${source}/docs/releasing.md`,
  "/docs/changelog/": `${source}/CHANGELOG.md`,
  "/docs/benchmarks/": `${source}/benchmarks/results/SUMMARY.md`,
  "/docs/architecture/": `${source}/docs/architecture.md`,
  "/docs/solid-tiga/": "/core/",
  "/docs/web/": "/web/",
  "/docs/vite/": "/vite/",
  "/docs/test/": "/test/",
}
