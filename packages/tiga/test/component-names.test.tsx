import {
  createSignal,
  Errored,
  flush,
  For,
  Loading,
  Match,
  Repeat,
  Reveal,
  Show,
  Switch as SolidSwitch,
} from "solid-js"
import { Scene } from "three"
import { afterEach, expect, it } from "vitest"
import { describeInstance, render, rootOf, type Instance, type TigaElement } from "solid-tiga"

// Dev reports name the component that wrote an element. Solid's control flow
// and Tiga's wrappers only render what a component wrote inside them.

let unmount: (() => void) | undefined
afterEach(() => {
  unmount?.()
  unmount = undefined
})

/** What a report calls every element under a fresh root, outermost first. */
function names(code: () => TigaElement): () => string[] {
  const root = rootOf(new Scene())
  unmount = render(code, root)
  flush()
  const walk = (node: Instance): string[] =>
    node.children.flatMap((child) =>
      child.object ? [describeInstance(child), ...walk(child)] : [],
    )
  return () => walk(root)
}

function Tree() {
  return <group />
}
function Trees() {
  return <For each={[1]}>{() => <Tree />}</For>
}
/** Yours, not Solid's. */
function Switch() {
  return <group />
}

const flows: [string, () => TigaElement][] = [
  ["For", () => <For each={[1]}>{() => <group />}</For>],
  [
    "For, not keyed",
    () => (
      <For each={[1]} keyed={false}>
        {() => <group />}
      </For>
    ),
  ],
  [
    "a For fallback",
    () => (
      <For each={[]} fallback={<group />}>
        {() => <mesh />}
      </For>
    ),
  ],
  ["Repeat", () => <Repeat count={1}>{() => <group />}</Repeat>],
  [
    "Show",
    () => (
      <Show when={true}>
        <group />
      </Show>
    ),
  ],
  ["a Show callback", () => <Show when={1}>{(value) => <group name={String(value())} />}</Show>],
  [
    "Switch and Match",
    () => (
      <SolidSwitch>
        <Match when={true}>
          <group />
        </Match>
      </SolidSwitch>
    ),
  ],
  [
    "a Switch fallback",
    () => (
      <SolidSwitch fallback={<group />}>
        <Match when={false}>
          <mesh />
        </Match>
      </SolidSwitch>
    ),
  ],
  [
    "Loading",
    () => (
      <Loading>
        <group />
      </Loading>
    ),
  ],
  [
    "Errored",
    () => (
      <Errored fallback={<mesh />}>
        <group />
      </Errored>
    ),
  ],
  [
    "Reveal",
    () => (
      <Reveal>
        <Loading>
          <group />
        </Loading>
      </Reveal>
    ),
  ],
  [
    "nested flow",
    () => (
      <Loading>
        <For each={[1]}>
          {() => (
            <Show when={true}>
              <group />
            </Show>
          )}
        </For>
      </Loading>
    ),
  ],
]

it.each(flows)("names the component around %s", (_, code) => {
  function Garden() {
    return code()
  }
  expect(names(() => <Garden />)()).toEqual(["<group> in <Garden>"])
})

it("keeps the name for rows and branches that come later", () => {
  const [rows, setRows] = createSignal<number[]>([])
  function Garden() {
    return <For each={rows()}>{() => <group />}</For>
  }
  const read = names(() => <Garden />)
  setRows([1, 2])
  flush()
  expect(read()).toEqual(["<group> in <Garden>", "<group> in <Garden>"])
})

it("names a component inside a flow component, not the one around it", () => {
  expect(names(() => <Trees />)()).toEqual(["<group> in <Tree>"])
})

it("names your own component that shares a name with Solid's", () => {
  expect(names(() => <Switch />)()).toEqual(["<group> in <Switch>"])
})

it("names no component when only flow is around the element", () => {
  expect(names(() => <For each={[1]}>{() => <group />}</For>)()).toEqual(["<group>"])
})
