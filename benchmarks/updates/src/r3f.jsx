import { memo, useState } from "react"
import { createRoot } from "react-dom/client"
import { Canvas, flushSync } from "@react-three/fiber"
import { bench, emptyRenderer, start } from "./harness.js"

const setters = []
let setList

function LocalBox({ i, x: first, y }) {
  const [x, setX] = useState(first)
  setters[i] = setX
  return (
    <mesh position-x={x} position-y={y}>
      <boxGeometry />
      <meshBasicMaterial color="#56ccf2" />
    </mesh>
  )
}

function Box({ x, y }) {
  return (
    <mesh position-x={x} position-y={y}>
      <boxGeometry />
      <meshBasicMaterial color="#56ccf2" />
    </mesh>
  )
}
const MemoBox = memo(Box)

function LocalList({ items }) {
  return items.map(({ x, y }, i) => <LocalBox key={i} i={i} x={x} y={y} />)
}

function List({ first, Item }) {
  const [items, setItems] = useState(first)
  setList = setItems
  return items.map(({ x, y }, i) => <Item key={i} x={x} y={y} />)
}

void bench(({ n, shape, id, app }) => {
  const local = shape === "local"
  const items = start(n)
  createRoot(app).render(
    <Canvas gl={({ canvas }) => emptyRenderer(canvas)} frameloop="demand">
      {local ? (
        <LocalList items={items} />
      ) : (
        <List first={items} Item={id === "r3f" ? MemoBox : Box} />
      )}
    </Canvas>,
  )
  if (local) {
    return {
      one: (i, x) => flushSync(() => setters[i](x)),
      all: (x) =>
        flushSync(() => {
          for (const set of setters) set(x)
        }),
    }
  }
  return {
    one: (i, x) => flushSync(() => setList((old) => old.with(i, { ...old[i], x }))),
    all: (x) => flushSync(() => setList((old) => old.map((item) => ({ ...item, x })))),
  }
})
