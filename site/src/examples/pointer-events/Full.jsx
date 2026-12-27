import { createSignal } from "solid-js"
import { Canvas } from "@solid-tiga/web"
import { SnowWall } from "../../scenes/carve.jsx"
import { Button, Panel } from "../../scenes/controls.jsx"

export default function App() {
  const [every, setEvery] = createSignal(true)
  const [round, setRound] = createSignal(0)
  let draw

  return (
    <>
      <Canvas
        fallback="webgl2"
        background="#f4f9fc"
        flat
        orthographic
        camera={{ zoom: 80 }}
      >
        <SnowWall
          round={round()}
          tool={(use) => (draw = use)}
          onPointerMove={(event) => {
            const points = every() ? event.coalesced : [event]
            for (const { x, y } of points) draw(x, y)
          }}
        />
      </Canvas>
      <Panel>
        <Button on={every()} onClick={() => setEvery(true)}>
          Every point
        </Button>
        <Button on={!every()} onClick={() => setEvery(false)}>
          Last point only
        </Button>
        <Button onClick={() => setRound((n) => n + 1)}>
          Fresh snow
        </Button>
      </Panel>
    </>
  )
}
