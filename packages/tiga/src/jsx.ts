// JSX props derived from the three.js classes in the catalogue, matching what
// renderer.ts does with each prop:
// - A property whose current value has set() (Vector3, Euler, Color, ...)
//   takes set()'s arguments as a tuple, or its one argument alone.
// - Any other data property is assigned as is.
// - `args` are the constructor's parameters, `attach` names the parent
//   property, and `ref` receives the renderer node (`.object` is the instance).
import type { Element as SolidElement } from "solid-js"
import type { Catalogue } from "./catalogue.ts"

// oxlint-disable-next-line typescript/no-explicit-any
type Fn = (...args: any[]) => any
// oxlint-disable-next-line typescript/no-explicit-any
type Constructor = abstract new (...args: any[]) => any

/** The node the renderer hands to Solid and to refs. */
export interface RendererNode<T = unknown> {
  readonly tag: string
  readonly object: T
  readonly parent: RendererNode | undefined
  readonly children: readonly RendererNode[]
}

type SetArgs<V> = V extends { set: (...args: infer A) => unknown } ? A : never
type SingleArg<A> = A extends [infer One] ? One : never
type Scalar<V> = V extends { setScalar: (scalar: number) => unknown } ? number : never
/** What the renderer accepts for a property whose value has set(); a number sets every axis. */
export type Settable<V> = SetArgs<V> | SingleArg<SetArgs<V>> | Scalar<V>
type PropValue<V> = V extends { set: Fn } ? (V extends { isTexture: true } ? V : Settable<V>) : V

type DataKeys<T> = { [K in keyof T]-?: T[K] extends Fn ? never : K }[keyof T] & string
type Reserved = "children" | "parent"

export type ElementProps<C extends Constructor, I = InstanceType<C>> = {
  [K in Exclude<DataKeys<I>, Reserved>]?: PropValue<I[K]>
} & {
  args?: ConstructorParameters<C>
  attach?: string
  ref?: (node: RendererNode<I>) => void
  children?: TigaElement
}

/** One intrinsic element per constructor in a catalogue object. */
export type IntrinsicsOf<C> = {
  [Tag in keyof C as C[Tag] extends Constructor ? Tag : never]: C[Tag] extends Constructor
    ? ElementProps<C[Tag]>
    : never
}

export type TigaElement = SolidElement | RendererNode | TigaArrayElement
export interface TigaArrayElement extends Array<TigaElement> {}

export type TigaIntrinsicElements = IntrinsicsOf<Catalogue>
