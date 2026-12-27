import { createSignal, For } from "solid-js"
import { Canvas } from "@solid-tiga/web"
import { PerspectiveCamera } from "three"
import { Cabin, Lantern, Night } from "../../scenes/cabin.jsx"
import { Button, Panel } from "../../scenes/controls.jsx"

function aim(position, target, fov) {
  const camera = new PerspectiveCamera(fov)
  camera.position.set(...position)
  camera.lookAt(...target)
  return camera
}

const cameras = {
  Front: aim([0, 0.6, 8], [0, 0.6, 0], 40),
  Above: aim([4, 8, 6], [0, 0, 0], 36),
  Door: aim([0.6, 0, 4.2], [-0.4, 0.1, 0], 60),
}

export default function App() {
  const [view, setView] = createSignal("Front")

  return (
    <>
      <Canvas
        fallback="webgl2"
        background="#0f2a4d"
        camera={cameras[view()]}
      >
        <Night>
          <Cabin lit />
          <Lantern lit />
        </Night>
      </Canvas>
      <Panel>
        <For each={Object.keys(cameras)}>
          {(name) => (
            <Button on={view() === name} onClick={() => setView(name)}>
              {name}
            </Button>
          )}
        </For>
      </Panel>
    </>
  )
}
