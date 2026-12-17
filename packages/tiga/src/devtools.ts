// A hook for dev tools that need every canvas from its first element:
// `tiga({ mcp: true })` sets one before the app runs, and <Canvas> and
// renderTest() wrap their scene with withDevtools(). With no hook set, the
// wrap is the scene code itself, so apps pay nothing.

import { createComponent, onCleanup } from "solid-js"
import type { TigaState } from "./context.ts"
import type { TigaElement } from "./jsx.ts"
import { Plugins, type TigaPlugin } from "./plugins.ts"

export interface DevtoolsHook {
  /** Plugins every canvas mounts around its scene, such as an inspector's. */
  plugins: readonly TigaPlugin[]
  /** A canvas mounted. Returns what to call when it unmounts. */
  canvas(state: TigaState): () => void
}

let hook: DevtoolsHook | undefined

/**
 * Set the hook. Elements read their plugins once, when they are created, so
 * set it before the first canvas mounts. A canvas mounted earlier keeps
 * what it had.
 */
export function setDevtoolsHook(next: DevtoolsHook | undefined): void {
  hook = next
}

/**
 * Wrap a canvas's scene code for the devtools hook, if one is set. For
 * platform packages: <Canvas> and renderTest() call it inside withTiga().
 */
export function withDevtools(state: TigaState, code: () => TigaElement): () => TigaElement {
  const current = hook
  if (!current) return code
  return () => {
    onCleanup(current.canvas(state))
    return createComponent(Plugins, {
      use: current.plugins,
      get children() {
        return code()
      },
    }) as unknown as TigaElement
  }
}
