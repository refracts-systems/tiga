// Types for `"jsxImportSource": "tiga"`. There is no runtime: @solidjs/compiler
// turns JSX into calls on the renderer exported from "tiga".
import type { TigaElement, TigaIntrinsicElements } from "./jsx.ts"

export declare namespace JSX {
  type Element = TigaElement
  interface ElementChildrenAttribute {
    children: {}
  }
  interface IntrinsicElements extends TigaIntrinsicElements {}
}
