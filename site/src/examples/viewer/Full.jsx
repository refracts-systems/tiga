import { createSignal, For } from "solid-js"
import { Canvas } from "@solid-tiga/web"
import { Orbit } from "../../scenes/orbit.jsx"
import { Product, Table } from "../../scenes/product.jsx"
import { Button, Panel, Slider } from "../../scenes/controls.jsx"

const finishes = { Night: "#0d4f7c", Ice: "#74bfe8", Wood: "#9a5f33" }

export default function App() {
  const [apart, setApart] = createSignal(0.35)
  const [finish, setFinish] = createSignal("Night")
  const [picked, setPicked] = createSignal()

  return (
    <>
      <Canvas
        fallback="webgl2"
        background="#e3edf4"
        camera={{ position: [2.5, 1.8, 7.2], fov: 40 }}
        onPointerMissed={() => setPicked()}
        shadows
        flat
      >
        <Orbit />
        <Table>
          <Product
            apart={apart()}
            color={finishes[finish()]}
            picked={picked()}
            onPick={setPicked}
          />
        </Table>
      </Canvas>
      <Panel>
        <Slider
          label="Take it apart"
          value={apart()}
          onInput={setApart}
        />
        <For each={Object.keys(finishes)}>
          {(name) => (
            <Button
              on={finish() === name}
              onClick={() => setFinish(name)}
            >
              {name}
            </Button>
          )}
        </For>
      </Panel>
    </>
  )
}
