import { createSignal } from "solid-js"
import { T } from "solid-tiga"
import { useCompute, useStorage } from "solid-tiga/tsl"
import { Canvas } from "@solid-tiga/web"
import { color, float, Fn, hash, instanceIndex, vec3 } from "three/tsl"
import { Sprite, SpriteNodeMaterial } from "three/webgpu"
import { Button, Panel } from "../../scenes/controls.jsx"

const count = 1000

function Snow(props) {
  const flakes = useStorage(count, "vec3")
  const flake = flakes.element(instanceIndex)

  const scatter = Fn(() => {
    const x = hash(instanceIndex).sub(0.5).mul(12)
    const y = hash(instanceIndex.add(count)).sub(0.5).mul(8)
    flake.assign(vec3(x, y, 0))
  })
  const fall = Fn(() => {
    const y = flake.y.sub(1 / 60)
    flake.y.assign(y.lessThan(-4).select(4, y))
  })
  useCompute(() => scatter().compute(count), { once: true })
  useCompute(() => fall().compute(count), {
    phase: "fixed",
    running: () => props.falling,
  })

  return (
    <T is={Sprite} count={count} frustumCulled={false}>
      <T
        is={SpriteNodeMaterial}
        positionNode={flake}
        colorNode={color("#2387bc")}
        scaleNode={float(0.06)}
      />
    </T>
  )
}

export default function App() {
  const [falling, setFalling] = createSignal(true)

  return (
    <>
      <Canvas background="#e3edf4">
        <Snow falling={falling()} />
      </Canvas>
      <Panel>
        <Button onClick={() => setFalling(!falling())}>
          {falling() ? "Pause" : "Let it snow"}
        </Button>
      </Panel>
    </>
  )
}
