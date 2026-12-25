import { createSignal, createStore, flush, For } from "solid-js"
import { render } from "@solidjs/web"
import { Canvas } from "@solid-tiga/web"
import { T } from "solid-tiga"
import { useUniform } from "solid-tiga/tsl"
import { MeshBasicNodeMaterial } from "three/webgpu"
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

function UniformBox(props) {
  const [level, setLevel] = createSignal(0)
  setters.push(setLevel)
  const node = useUniform(level)
  return (
    <mesh position-x={props.item.x} position-y={props.item.y}>
      <boxGeometry />
      <T is={MeshBasicNodeMaterial} colorNode={node} />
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
  const local = shape !== "lifted"
  const Item = { local: LocalBox, lifted: Box, uniform: UniformBox }[shape]
  const [items, setItems] = createStore(start(n))
  render(
    () => (
      <Canvas gl={({ canvas }) => emptyRenderer(canvas)} fallback="webgl2" frameloop="demand">
        <For each={items}>{(item) => <Item item={item} />}</For>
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
