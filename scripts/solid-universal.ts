// Compiles Solid JSX in .tsx files for Tiga's universal renderer, with Oxc only:
// oxc-transform strips TypeScript and keeps JSX, then @solidjs/compiler (Solid's
// native Oxc JSX compiler) turns the JSX into calls on the `solid-tiga` renderer.
// The hook shape is shared by Vite (Vitest) and Rolldown (tsdown).
import { transform as compileSolid } from "@solidjs/compiler"
import { transformSync as stripTypes } from "oxc-transform"
import { wrapLiveArgs } from "../packages/vite/src/live-args.ts"

export interface SolidUniversalOptions {
  /** Module the compiled JSX imports renderer calls from. Default `"solid-tiga"`. */
  moduleName?: string
  /** Emit Solid's dev labels (component and binding names). Default `false`. */
  dev?: boolean
}

export interface TransformPlugin {
  name: string
  enforce: "pre"
  transform(code: string, id: string): { code: string; map: null } | null
}

export function solidUniversal(options: SolidUniversalOptions = {}): TransformPlugin {
  const moduleName = options.moduleName ?? "solid-tiga"
  return {
    name: "tiga:solid-universal",
    enforce: "pre",
    transform(code, id) {
      const file = id.split("?")[0] ?? id
      if (!file.endsWith(".tsx") && !file.endsWith(".jsx")) return null
      const stripped = file.endsWith(".tsx")
        ? stripTypes(file, code, { lang: "tsx", jsx: "preserve" })
        : { code, errors: [] }
      if (stripped.errors.length > 0) {
        throw new Error(`${file}: ${stripped.errors.map((e) => e.message).join("; ")}`)
      }
      const out = compileSolid(wrapLiveArgs(stripped.code, file)?.code ?? stripped.code, {
        filename: file,
        generate: "universal",
        moduleName,
        dev: options.dev ?? false,
      })
      return { code: out.code, map: null }
    },
  }
}
