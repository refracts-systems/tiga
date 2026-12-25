import { createRenderEffect, getOwner, onCleanup, untrack } from "solid-js"
import { Color, Matrix3, Matrix4, Vector2, Vector3, Vector4 } from "three"
import { uniform } from "three/tsl"
import type { UniformNode } from "three/webgpu"
import { stateFor } from "../context.ts"
import { TigaError } from "../errors.ts"
import { componentNameOf } from "../renderer.ts"
import { checkPropValues, printValue, setInPlace, type Settable } from "../set-value.ts"
import { addUniform } from "../uniforms.ts"

// A signal drives a shader through a uniform: the graph is built once, and a
// change writes one value. A new node per change would compile the material
// again each time.

type Pair = Vector2 | readonly [number, number] | number
type Triple = Vector3 | readonly [number, number, number] | number
type Quad = Vector4 | readonly [number, number, number, number] | number

/** Each uniform type and the values its source may give. */
interface Sources {
  float: number
  int: number
  uint: number
  bool: boolean
  /** As a color prop: a CSS name, "#f2994a", 0xf2994a, "rgb(...)" or a Color. */
  color: Color | string | number | readonly [number, number, number]
  vec2: Pair
  ivec2: Pair
  uvec2: Pair
  vec3: Triple
  ivec3: Triple
  uvec3: Triple
  vec4: Quad
  ivec4: Quad
  uvec4: Quad
  mat3: Matrix3
  mat4: Matrix4
}

export type UniformType = keyof Sources

/** What `source` may return for a type. `undefined` keeps the last value, as in a prop. */
export type UniformSource<T extends UniformType> = () => Sources[T] | undefined

export interface UniformOptions<T extends UniformType = UniformType> {
  type?: T
  /** Names the uniform in frame traces, errors and createInspector(). */
  name?: string
}

type Given<T extends UniformType> = T | (UniformOptions<T> & { type: T })
type Inferred<T extends UniformType> = T | UniformOptions<T>

const vector2 = (): Vector2 => new Vector2()
const vector3 = (): Vector3 => new Vector3()
const vector4 = (): Vector4 => new Vector4()

/** The value a uniform of each type starts from. Always Tiga's own object, never the source's. */
const initial: { [T in UniformType]: () => unknown } = {
  float: () => 0,
  int: () => 0,
  uint: () => 0,
  bool: () => false,
  color: () => new Color(),
  vec2: vector2,
  ivec2: vector2,
  uvec2: vector2,
  vec3: vector3,
  ivec3: vector3,
  uvec3: vector3,
  vec4: vector4,
  ivec4: vector4,
  uvec4: vector4,
  mat3: () => new Matrix3(),
  mat4: () => new Matrix4(),
}

/** The type a value has when none is given. A string can only be a color. */
function inferType(value: unknown): UniformType | undefined {
  if (typeof value === "number") return "float"
  if (typeof value === "boolean") return "bool"
  if (typeof value === "string" || value instanceof Color) return "color"
  if (Array.isArray(value)) return ({ 2: "vec2", 3: "vec3", 4: "vec4" } as const)[value.length]
  if (value instanceof Vector2) return "vec2"
  if (value instanceof Vector3) return "vec3"
  if (value instanceof Vector4) return "vec4"
  if (value instanceof Matrix3) return "mat3"
  if (value instanceof Matrix4) return "mat4"
  return undefined
}

/** Numbers per axis a vector or color takes as an array. */
const axes = (target: object): number | undefined =>
  target instanceof Vector2
    ? 2
    : target instanceof Vector3 || target instanceof Color
      ? 3
      : target instanceof Vector4
        ? 4
        : undefined

/**
 * Whether a value is of the uniform's kind. three would not say: Vector3.set(4, 5)
 * keeps the old z, and the shader draws it.
 */
function fits(current: unknown, value: unknown): boolean {
  if (typeof current !== "object" || current === null) return typeof value === typeof current
  if (value instanceof (current.constructor as new () => object)) return true
  if (Array.isArray(value)) return value.length === axes(current)
  if (typeof value === "string") return current instanceof Color
  return typeof value === "number" && axes(current) !== undefined
}

function refuse(code: "TIGA_E008" | "TIGA_E023", what: string, value: unknown): never {
  throw new TigaError(code, `${what} = ${printValue(value)}`)
}

/** A three math object with the methods every one of them has. */
interface MathObject extends Settable {
  copy(from: unknown): unknown
  clone(): MathObject
  equals(other: unknown): boolean
}

/**
 * A TSL uniform that follows a signal. `source` runs in an effect, and a new
 * value is written to the uniform and asks for a frame. The material is not
 * compiled again, whatever the value.
 *
 * ```tsx
 * const heat = useUniform(() => props.heat)
 * <T is={MeshStandardNodeMaterial} colorNode={mix(cold, hot, heat)} />
 * ```
 *
 * The type comes from the first value: a number is a float, a string a color,
 * an array of 2 to 4 numbers a vector. Pass it when that is not what you mean
 * (`"color"` for a number, `"int"`), or when the first value is undefined. It
 * can't change later. Values follow the rules of props: `[1, 2, 3]`, one
 * number for every axis, any color three knows. TIGA_E008 for one three can't
 * use, TIGA_E023 for one of another type.
 *
 * Call it in the body of a component inside <Canvas>. The node works anywhere
 * TSL does: in `Fn()`, in compute, in several materials.
 */
export function useUniform<T extends UniformType>(
  source: UniformSource<T>,
  type: Given<T>,
): UniformNode<T>
export function useUniform(
  source: UniformSource<"float">,
  options?: Inferred<"float">,
): UniformNode<"float">
export function useUniform(
  source: UniformSource<"bool">,
  options?: Inferred<"bool">,
): UniformNode<"bool">
export function useUniform(
  source: () => Color | string | undefined,
  options?: Inferred<"color">,
): UniformNode<"color">
export function useUniform(
  source: () => Exclude<Pair, number> | undefined,
  options?: Inferred<"vec2">,
): UniformNode<"vec2">
export function useUniform(
  source: () => Exclude<Triple, number> | undefined,
  options?: Inferred<"vec3">,
): UniformNode<"vec3">
export function useUniform(
  source: () => Exclude<Quad, number> | undefined,
  options?: Inferred<"vec4">,
): UniformNode<"vec4">
export function useUniform(
  source: UniformSource<"mat3">,
  options?: Inferred<"mat3">,
): UniformNode<"mat3">
export function useUniform(
  source: UniformSource<"mat4">,
  options?: Inferred<"mat4">,
): UniformNode<"mat4">
export function useUniform(
  source: () => unknown,
  given?: UniformType | UniformOptions,
): UniformNode<UniformType> {
  const three = stateFor("useUniform()")
  const options: UniformOptions = typeof given === "string" ? { type: given } : (given ?? {})
  const component = componentNameOf(getOwner())
  const label = `uniform${options.name ? ` ${options.name}` : ""}${component ? ` in ${component}` : ""}`

  // Read once here, untracked: the node needs a type before a material uses it.
  // A pending async source suspends the component to its <Loading>.
  const first = untrack(source)
  const type = options.type ?? inferType(first) ?? refuse("TIGA_E023", label, first)
  const start = initial[type]()
  const scalar = typeof start !== "object"
  // The scratch copy tells a write that changed something from one that did not.
  const last = scalar ? undefined : (start as MathObject).clone()
  const node = uniform(start as number, type as "float") as unknown as { value: unknown }

  /** Write a value into the node. True when it changed. */
  const write = (value: unknown): boolean => {
    // As with props, undefined keeps what is there.
    if (value === undefined) return false
    if (!fits(node.value, value)) refuse("TIGA_E023", `${label} (${type})`, value)
    if (scalar) {
      if (checkPropValues && typeof value === "number" && !Number.isFinite(value)) {
        refuse("TIGA_E008", label, value)
      }
      if (Object.is(value, node.value)) return false
      node.value = value
      return true
    }
    const target = node.value as MathObject
    last?.copy(target)
    // Copied, not kept: the source's own vector must not change with the uniform.
    if (typeof value === "object" && !Array.isArray(value)) target.copy(value)
    else if (!setInPlace(target, value)) {
      // Keep drawing what it held: a refused preview leaves the scene up.
      target.copy(last)
      refuse("TIGA_E008", label, value)
    }
    return !target.equals(last)
  }

  write(first)
  // A render effect, as a prop: its errors reach <Errored>. createEffect() only logs them.
  let latest: unknown = first
  createRenderEffect(source, (value) => {
    if (value !== undefined) latest = value
    if (write(value)) three.invalidate({ source: label })
  })
  if (checkPropValues) {
    onCleanup(
      addUniform({
        node,
        type,
        name: options.name,
        component,
        scene: three.scene,
        source,
        given: () => latest,
        preview(value) {
          if (write(value)) three.invalidate({ source: "inspector" })
        },
      }),
    )
  }
  return node as unknown as UniformNode<UniformType>
}
