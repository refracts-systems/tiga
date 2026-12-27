export const release = "0.3.0"

const source = `https://github.com/refracts-systems/tiga/blob/v${release}`

// The header's package tabs. `core` is the npm package solid-tiga: the logo
// beside the tab already says that name. A tab with no pages yet opens the
// package's README at this release.
export const tabs = [
  { id: "core", name: "solid-tiga", href: "/core/" },
  { id: "web", name: "@solid-tiga/web", href: `${source}/packages/web/README.md` },
  {
    id: "editor",
    name: "@solid-tiga/web/editor",
    href: `${source}/packages/web/README.md#editing-the-scene-in-the-browser`,
  },
  { id: "test", name: "@solid-tiga/test", href: `${source}/packages/test/README.md` },
  { id: "vite", name: "@solid-tiga/vite", href: `${source}/packages/vite/README.md` },
]

/** `tab` is the header entry a page belongs to, `group` its column in the picker. */
export const pages = [
  {
    href: "/learn/",
    title: "Installation",
    tab: "learn",
    group: "Getting started",
    keywords: "install setup vite canvas solid jsx",
  },
  {
    href: "/learn/first-scene/",
    title: "Your first scene",
    tab: "learn",
    group: "Getting started",
    keywords: "tutorial beginner mesh light click snow shadow lantern cabin",
  },
  {
    href: "/learn/signals/",
    title: "Signals and props",
    tab: "learn",
    group: "Basics",
    keywords: "reactivity position move slab",
  },
  {
    href: "/learn/disposal/",
    title: "Disposal",
    tab: "learn",
    group: "Basics",
    keywords: "remove memory resource texture sharing cleanup",
  },
  {
    href: "/learn/upgrading/",
    title: "From 0.2 to 0.3",
    tab: "learn",
    group: "Moving to Tiga",
    keywords: "version migration coalesced pointer events shaders",
  },
  {
    href: "/core/",
    title: "core",
    tab: "core",
    keywords: "solid-tiga api reference packages three",
  },
  {
    href: "/core/use-frame/",
    title: "useFrame",
    tab: "core",
    group: "Hooks",
    keywords:
      "solid-tiga delta animation loop phases running camera late why is my canvas still rendering TIGA_E011 TIGA_E020",
  },
  {
    href: "/core/use-uniform/",
    title: "useUniform",
    tab: "core",
    group: "Shaders",
    keywords: "solid-tiga tsl shaders heat avoid recompilation TIGA_E023",
  },
  {
    href: "/core/use-compute/",
    title: "useStorage and useCompute",
    tab: "core",
    group: "Shaders",
    keywords: "solid-tiga tsl gpu buffer storage TIGA_E024 TIGA_E025",
  },
  { href: "/demos/", title: "Interactive demos", tab: "demos", keywords: "examples" },
  {
    href: "/demos/winter/",
    title: "Winter scene",
    tab: "demos",
    group: "Showpieces",
    keywords: "source snow aurora gltf lights blender",
  },
]

/** Links the picker shows beside a tab's own pages. */
const elsewhere = {
  core: [
    { group: "When it breaks", title: "Error codes", href: `${source}/docs/errors.md` },
    {
      group: "When it breaks",
      title: "Troubleshooting",
      href: `${source}/docs/troubleshooting.md`,
    },
  ],
  learn: [
    {
      group: "Moving to Tiga",
      title: "From React Three Fiber",
      href: `${source}/docs/r3f-port.md`,
    },
  ],
}

/** The picker's columns for a tab: `[group, links]`. */
export function columns(tab) {
  const links = [...pages.filter((p) => p.tab === tab && p.group), ...(elsewhere[tab] ?? [])]
  return Object.entries(Object.groupBy(links, (link) => link.group))
}

export const tabName = (tab) => ({ learn: "Learn", demos: "Demos" })[tab] ?? tab

/** Addresses the site used before, and where each went. */
export const moved = {
  "/reference/": "/core/",
  "/reference/use-frame/": "/core/use-frame/",
  "/reference/use-uniform/": "/core/use-uniform/",
  "/reference/compute/": "/core/use-compute/",
}
