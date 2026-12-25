import { memo, useLayoutEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { Canvas, extend, flushSync, useThree } from "@react-three/fiber"
import { uniform } from "three/tsl"
import { MeshBasicNodeMaterial } from "three/webgpu"
import { bench, emptyRenderer, start } from "./harness.js"

extend({ MeshBasicNodeMaterial })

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

function UniformBox({ i, x, y }) {
  const [level, setLevel] = useState(0)
  setters[i] = setLevel
  const [node] = useState(() => uniform(0))
  const invalidate = useThree((state) => state.invalidate)
  useLayoutEffect(() => {
    node.value = level
    invalidate()
  }, [node, level, invalidate])
  return (
    <mesh position-x={x} position-y={y}>
      <boxGeometry />
      <meshBasicNodeMaterial colorNode={node} />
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

function LocalList({ items, Item }) {
  return items.map(({ x, y }, i) => <Item key={i} i={i} x={x} y={y} />)
}

function List({ first, Item }) {
  const [items, setItems] = useState(first)
  setList = setItems
  return items.map(({ x, y }, i) => <Item key={i} x={x} y={y} />)
}

void bench(({ n, shape, id, app }) => {
  const local = shape !== "lifted"
  const items = start(n)
  createRoot(app).render(
    <Canvas gl={({ canvas }) => emptyRenderer(canvas)} frameloop="demand">
      {local ? (
        <LocalList items={items} Item={shape === "uniform" ? UniformBox : LocalBox} />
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
