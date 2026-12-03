import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { Scene } from "three"
import { describe, expect, it } from "vitest"
import { createElement, render, rootOf, TigaError, type TigaElement } from "solid-tiga"

// Phase 1 exit check: "an agent fixes a planted error from its message".
//
// The planted error is the misspelt tag in examples/demos/src/demos/error.jsx.
// This test builds each tag of that demo's <Typo> scene with the real runtime,
// takes the TigaError message, and hands only that message and the file text
// to fixFromMessage(): a stand-in for an agent that knows nothing about Tiga
// beyond what the message says. The fixed file must then build cleanly.

const demoFile = fileURLToPath(
  new URL("../../../examples/demos/src/demos/error.jsx", import.meta.url),
)

/** The JSX tags of one component in a source file, in order. */
function tagsOf(source: string, component: string): string[] {
  const start = source.indexOf(`function ${component}()`)
  const end = source.indexOf("\n}\n", start)
  const body = source.slice(start, end)
  return [...body.matchAll(/<([a-z][A-Za-z]*)\b/g)].map((match) => match[1] ?? "")
}

/** Build every tag the way the renderer does; return the first error's message. */
function buildTags(tags: string[]): string | undefined {
  for (const tag of tags) {
    try {
      render(() => createElement(tag) as unknown as TigaElement, rootOf(new Scene()))()
    } catch (error) {
      if (error instanceof TigaError) return error.message
      throw error
    }
  }
  return undefined
}

/** What an agent can do with nothing but the message: apply the fix it names. */
function fixFromMessage(message: string, source: string): string {
  const wrong = /<([A-Za-z]+)> is not in the catalogue/.exec(message)?.[1]
  const right = /Did you mean <([A-Za-z]+)>\?/.exec(message)?.[1]
  if (!wrong || !right) throw new Error(`the message does not say what to change: ${message}`)
  return source.replaceAll(`<${wrong}`, `<${right}`).replaceAll(`</${wrong}>`, `</${right}>`)
}

describe("Phase 1 exit check", () => {
  it("fixes the planted error in the demo from its message alone", () => {
    const source = readFileSync(demoFile, "utf8")
    const message = buildTags(tagsOf(source, "Typo"))
    // If this fails, the demo no longer plants an error.
    expect(message).toBeDefined()
    expect(message).toContain("TIGA_E001")
    expect(message).toContain("docs/errors.md#tiga_e001")

    const fixed = fixFromMessage(message ?? "", source)
    expect(buildTags(tagsOf(fixed, "Typo"))).toBeUndefined()
    // The fix is the one a person would make: the Typo scene now matches the Fixed one.
    expect(tagsOf(fixed, "Typo")).toEqual(tagsOf(source, "Fixed"))
  })
})
