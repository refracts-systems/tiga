import { omit, untrack } from "solid-js"
import { tagOf } from "./catalogue.ts"
import type { ElementProps, TigaElement } from "./jsx.ts"
import { createElement, memo, spread } from "./renderer.ts"

// <T is={Class}>: an element for any class, without extend(). The class gets
// a private tag (tagOf), so the renderer builds, attaches and disposes it like
// a catalogue tag, and props follow the class's types. Changing `is` builds a
// new object, as changing the tag would.

// oxlint-disable-next-line typescript/no-explicit-any
type Constructor = abstract new (...args: any[]) => any

/** Props of <T>: `is`, then the props of an element for that class. */
export type TProps<C extends Constructor> = { is: C } & NoInfer<ElementProps<C>>

/**
 * An element for any three.js class, or your own, without extend():
 *
 *     <T is={TorusGeometry} args={[1, 0.3]} />
 *     <T is={OrbitControls} args={[camera, canvas]} enableDamping />
 *
 * Props, `args`, events and `ref` take their types from the class.
 */
export function T<C extends Constructor>(props: TProps<C>): TigaElement {
  const rest = omit(props as Record<string, unknown>, "is")
  return memo(() => {
    const tag = tagOf(props.is as unknown as new (...args: unknown[]) => unknown)
    return untrack(() => {
      // Constructor args at creation, so the object is not built twice.
      const args = (props as { args?: unknown }).args
      const node = createElement(tag, args === undefined ? undefined : { args })
      spread(node, rest)
      return node
    })
  }, false) as unknown as TigaElement
}
