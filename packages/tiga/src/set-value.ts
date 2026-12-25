import { Color } from "three"

// How a value reaches a three object that is mutated in place (Vector3, Euler,
// Color, Matrix4): shared by element props and useUniform().

/** A three math object: only what setting one needs. */
export interface Settable {
  set(...values: unknown[]): unknown
  setScalar?(value: number): unknown
  toArray?(): unknown[]
  isColor?: boolean
  isEuler?: boolean
}

/** Finite-axis checks for TIGA_E008: development and test only (allocates toArray). */
export const checkPropValues: boolean = process.env.NODE_ENV !== "production"

/**
 * Set `target` in place, never replace it. An array gives one number per
 * axis, a single number sets every axis (scale={2}), as in R3F. A Color takes
 * a number as hex, so it keeps set().
 *
 * False when three would draw wrong or nothing without saying why: a short
 * array or a string leaves an axis undefined or NaN, and an unknown color
 * name is ignored. Always true in production, where the check is skipped.
 */
export function setInPlace(target: Settable, value: unknown): boolean {
  if (checkPropValues && target.isColor && typeof value === "string" && !isColorString(value)) {
    return false
  }
  if (Array.isArray(value)) target.set(...value)
  else if (typeof value === "number" && typeof target.setScalar === "function" && !target.isColor) {
    target.setScalar(value)
  } else target.set(value)
  return (
    !checkPropValues ||
    typeof target.toArray !== "function" ||
    isFinitePart(target.toArray(), target.isEuler === true)
  )
}

/** Every part of a toArray() result is a finite number, except an Euler's rotation order. */
function isFinitePart(parts: unknown[], isEuler: boolean): boolean {
  return parts.every((part, index) =>
    typeof part === "number" ? Number.isFinite(part) : isEuler && index === 3,
  )
}

/** A string three's Color.set() accepts: a CSS name, #rgb or #rrggbb, rgb() or hsl(). */
function isColorString(value: string): boolean {
  const text = value.trim().toLowerCase()
  if (/^#([\da-f]{3}|[\da-f]{6})$/.test(text)) return true
  if (/^(rgba?|hsla?)\(/.test(text)) return true
  return text in Color.NAMES
}

/** A value as an error shows it. */
export function printValue(value: unknown): string {
  try {
    // undefined and functions have no JSON.
    return JSON.stringify(value) ?? String(value)
  } catch {
    // A value that points back at itself.
    return "…"
  }
}
