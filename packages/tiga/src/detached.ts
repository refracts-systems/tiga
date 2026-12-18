import { getOwner, runWithOwner, type Owner } from "solid-js"

/** The owner of the ref runDetached() is running, so useThree() can still find the Canvas. */
let refOwner: Owner | null = null

/**
 * Run a ref callback with no owner: no link to the component being made, so
 * a read of data still loading cannot hold that component (see ref in
 * renderer.ts). useThree() still finds the Canvas through detachedOwner();
 * other contexts do not reach a ref.
 */
export function runDetached(fn: () => void): void {
  const outer = refOwner
  refOwner = getOwner()
  try {
    runWithOwner(null, fn)
  } finally {
    refOwner = outer
  }
}

/** The owner a ref was made under, while runDetached() runs it. */
export function detachedOwner(): Owner | null {
  return refOwner
}
