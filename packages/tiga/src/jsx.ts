// JSX props derived from the three.js classes in the catalogue, matching what
// renderer.ts does with each prop:
// - A property whose current value has set() (Vector3, Euler, Color, ...)
//   takes set()'s arguments as a tuple, or its one argument alone.
// - Dashed pierced props (position-x, material-color) at depth 2, as in R3F.
// - Any other data property is assigned as is.
// - `args` are the constructor's parameters, `attach` names the parent
//   property (a path such as "material.map", or a function), and `ref`
//   receives the renderer node (`.object` is the instance).
// - <primitive object={...}> shows an object you built; Tiga never disposes it.
// - Classes added with extend() get types through the TigaElements interface.
import type { Element as SolidElement } from "solid-js"
import type { Object3D } from "three"
import type { Catalogue } from "./catalogue.ts"
import type { ThreeEvent } from "./events.ts"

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

/** Nested object fields that pierced props can walk into (not null/undefined/functions). */
type NestableKeys<T> = {
  [K in DataKeys<T>]: NonNullable<T[K]> extends Fn
    ? never
    : NonNullable<T[K]> extends object
      ? K
      : never
}[DataKeys<T>]

type UnionToIntersection<U> = (U extends unknown ? (k: U) => void : never) extends (
  k: infer I,
) => void
  ? I
  : never

/**
 * R3F-style pierced props at depth 2: `position-x`, `material-color`.
 * Each dashed attribute is its own Solid binding.
 */
type PiercedProps<T> = [NestableKeys<T>] extends [never]
  ? unknown
  : UnionToIntersection<
      {
        [K in NestableKeys<T>]: {
          [P in DataKeys<NonNullable<T[K]>> as `${K & string}-${P}`]?: PropValue<
            NonNullable<T[K]>[P]
          >
        }
      }[NestableKeys<T>]
    >

/** Pointer events, on elements whose object is an Object3D. */
export type EventProps<I> = {
  onClick?: (event: ThreeEvent<I>) => void
  onPointerDown?: (event: ThreeEvent<I>) => void
  onPointerUp?: (event: ThreeEvent<I>) => void
  onPointerMove?: (event: ThreeEvent<I>) => void
  onPointerOver?: (event: ThreeEvent<I>) => void
  onPointerOut?: (event: ThreeEvent<I>) => void
  onPointerEnter?: (event: ThreeEvent<I>) => void
  onPointerLeave?: (event: ThreeEvent<I>) => void
  /** The platform cancelled the pointer (a touch turned into a scroll, say). */
  onPointerCancel?: (event: ThreeEvent<I>) => void
  /** Both down and up hit this object, twice in a row. */
  onDoubleClick?: (event: ThreeEvent<I>) => void
  /** A secondary click on this object. `event.nativeEvent.preventDefault()` hides the browser menu. */
  onContextMenu?: (event: ThreeEvent<I>) => void
  /** `event.deltaY` and `event.deltaX` carry the wheel distance. */
  onWheel?: (event: ThreeEvent<I>) => void
  /** This object held the pointer (setPointerCapture) and lost it: the pointer went up, or released. */
  onLostPointerCapture?: (event: ThreeEvent<I>) => void
  /** A click, double click or context menu landed somewhere else. */
  onPointerMissed?: (event: ThreeEvent<I>) => void
}

export type ElementProps<C extends Constructor, I = InstanceType<C>> = (I extends Object3D
  ? EventProps<I>
  : unknown) & {
  [K in Exclude<DataKeys<I>, Reserved>]?: PropValue<I[K]>
} & PiercedProps<I> & {
    args?: ConstructorParameters<C>
    attach?: string | AttachFunction<I>
    /** Keep this element's object and its shadow subtree out of automatic disposal (R3F / gltfjsx). */
    dispose?: null
    ref?: (node: RendererNode<I>) => void
    children?: TigaElement
  } & TigaPluginProps

/**
 * Attach a child by hand: put `self` into `parent` and return how to take it
 * out again. Tiga calls the cleanup when the child unmounts or re-attaches.
 */
// oxlint-disable-next-line typescript/no-explicit-any
export type AttachFunction<I = any> = (parent: any, self: I) => void | (() => void)

/** Props of <primitive>. Other props are set on the object like any element's. */
export type PrimitiveProps = EventProps<Object3D> & {
  /** undefined or null shows nothing until the object arrives. */
  object: object | null | undefined
  attach?: string | AttachFunction
  /** Keep this element's object and its shadow subtree out of automatic disposal (R3F / gltfjsx). */
  dispose?: null
  ref?: (node: RendererNode) => void
  children?: TigaElement
} & TigaPluginProps &
  Record<string, unknown>

/**
 * Elements for classes registered with extend(), keyed by class name:
 * `ExtendedElements<{ OrbitControls: typeof OrbitControls }>` types `<orbitControls>`.
 */
export type ExtendedElements<T> = {
  [K in keyof T & string as Uncapitalize<K>]: T[K] extends Constructor ? ElementProps<T[K]> : never
}

/**
 * Empty until an app adds to it. After extend({ OrbitControls }):
 *
 *     declare module "solid-tiga" {
 *       interface TigaElements extends ExtendedElements<{ OrbitControls: typeof OrbitControls }> {}
 *     }
 */
// oxlint-disable-next-line typescript/no-empty-interface, typescript/no-empty-object-type
export interface TigaElements {}

/**
 * Props that plugins add to every element. Empty until a plugin adds to it:
 *
 *     declare module "solid-tiga" {
 *       interface TigaPluginProps { rigidBody?: "dynamic" | "fixed" }
 *     }
 */
// oxlint-disable-next-line typescript/no-empty-interface, typescript/no-empty-object-type
export interface TigaPluginProps {}

/** One intrinsic element per constructor in a catalogue object. */
export type IntrinsicsOf<C> = {
  [Tag in keyof C as C[Tag] extends Constructor ? Tag : never]: C[Tag] extends Constructor
    ? ElementProps<C[Tag]>
    : never
}

export type TigaElement = SolidElement | RendererNode | TigaArrayElement
export interface TigaArrayElement extends Array<TigaElement> {}

export type TigaIntrinsicElements = IntrinsicsOf<Catalogue> & {
  primitive: PrimitiveProps
} & TigaElements
