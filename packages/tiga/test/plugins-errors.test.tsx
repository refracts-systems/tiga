import { Scene } from "three"
import { expect, it } from "vitest"
import { Plugins, render, rootOf, TigaError, type TigaPlugin } from "solid-tiga"

// One throw per file: a throw during render halts Solid for the rest of it.

it("refuses a plugin that claims a reserved prop, or a prop another plugin owns", () => {
  const reserved: TigaPlugin = { name: "bad", props: ["onClick"] }
  const a: TigaPlugin = { name: "a", props: ["mass"] }
  const b: TigaPlugin = { name: "b", props: ["mass"] }
  const codes: string[] = []
  for (const use of [[reserved], [a, b]]) {
    try {
      render(() => <Plugins use={use}>{null}</Plugins>, rootOf(new Scene()))
    } catch (error) {
      if (error instanceof TigaError) codes.push(error.message.split(".")[0] ?? "")
    }
  }
  expect(codes).toEqual([
    'TIGA_E021: plugin "bad" claims onClick, which Tiga reserves',
    'TIGA_E021: plugins "a" and "b" both claim mass',
  ])
})
