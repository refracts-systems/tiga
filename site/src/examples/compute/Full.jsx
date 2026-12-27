import { createSignal } from "solid-js"
import { Canvas } from "@solid-tiga/web"
import { Blizzard } from "../../scenes/blizzard.jsx"
import { Button, Panel } from "../../scenes/controls.jsx"

export default function App() {
  const [blowing, setBlowing] = createSignal(true)
  const [spot, setSpot] = createSignal([0, 0, 0])
  const count = innerWidth < 700 ? 30_000 : 100_000

  return (
    <>
      <Canvas
        background="#123a63"
        camera={{ position: [0, 0, 9], fov: 50 }}
      >
        <Blizzard count={count} spot={spot()} blowing={blowing()} />
        <mesh onPointerMove={({ point }) => setSpot(point.toArray())}>
          <planeGeometry args={[60, 40]} />
          <meshBasicMaterial colorWrite={false} depthWrite={false} />
        </mesh>
      </Canvas>
      <Panel>
        <Button onClick={() => setBlowing(!blowing())}>
          {blowing() ? "Hold still" : "Blow"}
        </Button>
      </Panel>
    </>
  )
}
