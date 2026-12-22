import { createSignal, createStore, flush, For } from "solid-js"
import { render } from "@solidjs/web"
import { Canvas } from "@solid-tiga/web"
import { bench, emptyRenderer, start } from "./harness.js"

const setters = []

function LocalBox(props) {
  const [x, setX] = createSignal(props.item.x)
  setters.push(setX)
  return (
    <mesh position-x={x()} position-y={props.item.y}>
      <boxGeometry />
      <meshBasicMaterial color="#56ccf2" />
    </mesh>
  )
}

function Box(props) {
  return (
    <mesh position-x={props.item.x} position-y={props.item.y}>
      <boxGeometry />
      <meshBasicMaterial color="#56ccf2" />
    </mesh>
  )
}

void bench(({ n, shape, app }) => {
  const local = shape === "local"
  const [items, setItems] = createStore(start(n))
  render(
    () => (
      <Canvas gl={({ canvas }) => emptyRenderer(canvas)} fallback="webgl2" frameloop="demand">
        <For each={items}>{(item) => (local ? <LocalBox item={item} /> : <Box item={item} />)}</For>
      </Canvas>
    ),
    app,
  )
  if (local) {
    return {
      one: (i, x) => {
        setters[i](x)
        flush()
      },
      all: (x) => {
        for (const set of setters) set(x)
        flush()
      },
    }
  }
  return {
    one: (i, x) => {
      setItems((draft) => {
        draft[i].x = x
      })
      flush()
    },
    all: (x) => {
      setItems((draft) => {
        for (const item of draft) item.x = x
      })
      flush()
    },
  }
})
