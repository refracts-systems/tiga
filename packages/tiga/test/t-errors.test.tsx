import { Group, Scene } from "three"
import { expect, it } from "vitest"
import { registerTag, render, rootOf } from "solid-tiga"

// Its own file: a throw during render halts Solid's reactive system for the
// rest of the file.
it("names the class in errors, not the compiled tag", () => {
  registerTag("tiga-light-test", Group, "PointLight")
  expect(() =>
    render(
      () => (
        // @ts-expect-error a compiled tag has no JSX type
        <tiga-light-test attach="nowhere.deep" />
      ),
      rootOf(new Scene()),
    ),
  ).toThrow(/<T is=\{PointLight\} attach="nowhere.deep">/)
})
