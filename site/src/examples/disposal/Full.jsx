import { createSignal, For } from "solid-js"
import { Canvas } from "@solid-tiga/web"
import { Block, Memory, spots } from "../../scenes/melt.jsx"
import { Button, Note, Panel } from "../../scenes/controls.jsx"

export default function App() {
  const [blocks, setBlocks] = createSignal(spots)
  const [held, setHeld] = createSignal(0)
  const remove = (gone) =>
    setBlocks((list) => list.filter((spot) => spot !== gone))

  return (
    <>
      <Canvas
        fallback="webgl2"
        background="#e3edf4"
        camera={{ position: [0, 0, 9], fov: 42 }}
      >
        <ambientLight intensity={1.5} />
        <directionalLight position={[-3, 6, 5]} intensity={2} />
        <For each={blocks()}>
          {(spot) => <Block spot={spot} onGone={() => remove(spot)} />}
        </For>
        <Memory onCount={setHeld} />
      </Canvas>
      <Panel>
        <Note>
          Click a block to melt it. The GPU holds {held()} geometries.
        </Note>
        <Button onClick={() => setBlocks([])}>Melt all</Button>
        <Button onClick={() => setBlocks(spots)}>Freeze again</Button>
      </Panel>
    </>
  )
}
