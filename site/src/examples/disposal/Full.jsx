import { createSignal, For } from "solid-js"
import { Canvas } from "@solid-tiga/web"
import { Block, Memory, spots } from "../../scenes/melt.jsx"
import { Button, Note, Panel } from "../../scenes/controls.jsx"

export default function App() {
  const [blocks, setBlocks] = createSignal(spots)
  const [held, setHeld] = createSignal(0)
  const [melt, setMelt] = createSignal(false)
  const remove = (gone) =>
    setBlocks((list) => list.filter((spot) => spot !== gone))

  const freeze = () => {
    setMelt(false)
    // New blocks, none of them half melted.
    setBlocks(spots.map((spot) => ({ ...spot })))
  }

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
          {(spot) => (
            <Block
              spot={spot}
              melt={melt()}
              onGone={() => remove(spot)}
            />
          )}
        </For>
        <Memory onCount={setHeld} />
      </Canvas>
      <Panel>
        <Note>
          {blocks().length > 0
            ? "Click a block to melt it."
            : "All melted."}
          {" Geometries on the GPU: "}
          {held()}
        </Note>
        <Button onClick={() => setMelt(true)}>Melt all</Button>
        <Button onClick={freeze}>Freeze again</Button>
      </Panel>
    </>
  )
}
