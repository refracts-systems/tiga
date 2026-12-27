import { createEffect, getOwner, runWithOwner } from "solid-js"
import { Scene, type Object3D } from "three"
import { useThree, withTiga, type TigaState } from "./context.ts"
import type { TigaElement } from "./jsx.ts"
import { observeRootFor, render, rootOf } from "./renderer.ts"

// createPortal: render Tiga JSX into another Object3D (or Scene), as in R3F.
// Call it in a component body under <Canvas> / renderTest(); it returns null.
// Children keep useThree()/useFrame() from the enclosing canvas, with
// useThree().scene set to the portal scene (injected when the container is not
// a Scene). The container must sit in the drawn scene graph for the children
// to appear and receive pointer events — parenting only; FBO / HUD multi-pass
// is Phase 7.
//
// universal's render() ends with flush(). Solid 2 treats flush inside an effect
// apply as a no-op (FLUSH_IN_EFFECT_CALLBACK) and can leave the graph corrupt,
// so the mount is deferred to a microtask.

/**
 * Render `children` into `container`. If `container` is not a `Scene`, Tiga
 * injects one under it and mounts there so `useThree().scene` stays a Scene.
 *
 *     createPortal(
 *       () => (
 *         <mesh>
 *           <boxGeometry />
 *         </mesh>
 *       ),
 *       () => group,
 *     )
 */
export function createPortal(
  children: () => TigaElement,
  container: Object3D | (() => Object3D),
): null {
  const parent = useThree()
  const owner = getOwner()
  const get = typeof container === "function" ? container : () => container

  createEffect(
    () => get(),
    (target) => {
      const { scene: portalScene, injected } = resolvePortalScene(target)
      // A root of its own, so its changes must reach the canvas's loop from here:
      // the observer on the canvas's root doesn't hear them.
      const root = rootOf(portalScene)
      const unobserve = observeRootFor(root, parent.loop)
      let unmount: (() => void) | undefined
      let alive = true
      // Defer past the effect apply: render() flushes, which is a no-op (and
      // unsafe) while the outer flush is still running effects.
      queueMicrotask(() => {
        if (!alive) return
        unmount = runWithOwner(owner, () =>
          render(withTiga(portalState(parent, portalScene), children), root),
        )
      })
      return () => {
        alive = false
        unmount?.()
        unobserve()
        if (injected) target.remove(portalScene)
        parent.invalidate({ source: "createPortal" })
      }
    },
  )

  return null
}

function resolvePortalScene(container: Object3D): { scene: Scene; injected: boolean } {
  if (container instanceof Scene) return { scene: container, injected: false }
  const scene = new Scene()
  container.add(scene)
  return { scene, injected: true }
}

/** Parent canvas state with `scene` swapped for the portal's. Keep getters live. */
function portalState(parent: TigaState, scene: Scene): TigaState {
  return {
    scene,
    get camera() {
      return parent.camera
    },
    get renderer() {
      return parent.renderer
    },
    get backend() {
      return parent.backend
    },
    loop: parent.loop,
    invalidate: (arg) => parent.invalidate(arg),
    size: parent.size,
    viewport: parent.viewport,
    pointer: parent.pointer,
    clock: parent.clock,
    setDpr: (dpr) => parent.setDpr(dpr),
  }
}
