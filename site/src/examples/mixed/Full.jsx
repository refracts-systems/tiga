import { createSignal, For } from "solid-js"
import { Canvas } from "@solid-tiga/web"
import { Grove } from "../../scenes/grove.jsx"
import { Button, Panel } from "../../scenes/controls.jsx"

const names = ["Ask", "Bo", "Eik", "Gran", "Lind", "Pil"]
const plant = (i) => ({
  name: names[i],
  x: (i - 2.5) * 1.6,
  height: 0.9 + ((i * 7) % 5) * 0.16,
})

export default function App() {
  const [trees, setTrees] = createSignal([0, 1, 2, 4].map(plant))
  const [near, setNear] = createSignal()

  function cut(tree) {
    setNear()
    setTrees(trees().filter((other) => other !== tree))
  }
  function grow() {
    const free = names.findIndex(
      (name) => !trees().some((tree) => tree.name === name),
    )
    if (free >= 0) setTrees([...trees(), plant(free)])
  }

  return (
    <>
      <Canvas
        fallback="webgl2"
        background="#cfe3f0"
        camera={{ position: [0, 0.4, 7], fov: 48 }}
        flat
      >
        <Grove
          trees={trees()}
          near={near()}
          onNear={setNear}
          onCut={cut}
        />
      </Canvas>
      <For each={trees()}>
        {(tree) => (
          <button
            class="label"
            style={{ position: "absolute", top: 0, left: 0 }}
            ref={(element) => (tree.label = element)}
            aria-label={`Cut ${tree.name}`}
            data-near={near() === tree ? "" : undefined}
            onPointerEnter={() => setNear(tree)}
            onPointerLeave={() => setNear()}
            onClick={() => cut(tree)}
          >
            {tree.name}
          </button>
        )}
      </For>
      <Panel>
        <Button onClick={grow}>Plant a fir</Button>
        <span>{trees().length} of 6</span>
      </Panel>
    </>
  )
}
