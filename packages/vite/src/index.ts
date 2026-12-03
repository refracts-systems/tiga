// @solid-tiga/vite: compile Solid JSX so one file can hold both DOM and Tiga elements.
//
// Solid's compiler routes each tag at compile time. With generate: "dynamic",
// tags listed in the "dom" renderer compile to @solidjs/web (template, insert)
// and every other tag compiles to Tiga (createElement, insertNode). Nesting a
// tag of one renderer directly inside the other is a compile error, so a
// <div> inside a <mesh> fails the build instead of failing at runtime.

import solid, { type Options as SolidPluginOptions, type SolidOptions } from "@solidjs/vite-plugin"
import { DOMElements, MathMLElements, SVGElements } from "@solidjs/web"
import { TigaError } from "solid-tiga/errors"
import type { Plugin } from "vite"

/**
 * DOM, SVG and MathML tag names that are also three.js class names. They
 * compile for the DOM unless listed in `tigaTags`.
 */
export const clashingTags: readonly string[] = ["audio", "line", "path", "source"]

export interface TigaPluginOptions extends Omit<Partial<SolidPluginOptions>, "ssr" | "start"> {
  /**
   * Compile DOM tags with `@solidjs/web` next to Tiga tags (`generate: "dynamic"`).
   * Set `false` where there is no DOM, such as NativeScript: every tag then
   * compiles for Tiga (`generate: "universal"`). Default `true`.
   */
  dom?: boolean
  /** Extra tags to compile for the DOM, such as custom elements (`my-widget`). */
  domTags?: readonly string[]
  /**
   * Tags to compile for Tiga even though the DOM, SVG or MathML has them too,
   * such as `line` for `THREE.Line`. See `clashingTags`.
   */
  tigaTags?: readonly string[]
}

/** The tags compiled for the DOM under these options, sorted. */
export function domTagsFor(options: TigaPluginOptions = {}): string[] {
  const tags = new Set<string>([...DOMElements, ...SVGElements, ...MathMLElements])
  for (const tag of options.domTags ?? []) tags.add(tag)
  for (const tag of options.tigaTags ?? []) tags.delete(tag)
  return [...tags].toSorted()
}

/**
 * The `@solidjs/compiler` options Tiga needs. Use this to configure
 * `@solidjs/vite-plugin` (or another Solid integration) yourself; most apps
 * want `tiga()` instead.
 */
export function tigaSolidOptions(options: TigaPluginOptions = {}): SolidOptions {
  if (options.dom === false) {
    return { generate: "universal", moduleName: "solid-tiga", ...options.solid }
  }
  return {
    generate: "dynamic",
    moduleName: "solid-tiga",
    renderers: [{ name: "dom", moduleName: "@solidjs/web", elements: domTagsFor(options) }],
    ...options.solid,
  }
}

/**
 * Vite plugin for Tiga apps. Wraps `@solidjs/vite-plugin` and sets the
 * compiler so DOM and Tiga JSX can share a file. Client builds only: `ssr`
 * and `start` throw TIGA_E006.
 */
export function tiga(options: TigaPluginOptions = {}): Plugin[] {
  for (const option of ["ssr", "start"]) {
    if (option in options && (options as Record<string, unknown>)[option]) {
      throw new TigaError("TIGA_E006", option)
    }
  }
  const { dom: _dom, domTags: _domTags, tigaTags: _tigaTags, ...rest } = options
  return solid({ ...rest, solid: tigaSolidOptions(options) })
}

export default tiga
