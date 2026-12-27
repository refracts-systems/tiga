import { createSignal, For } from "solid-js"
import { useGraph, useLoader } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { Day } from "../../scenes/day.jsx"
import { Button, Panel } from "../../scenes/controls.jsx"

const names = ["Door", "Window", "Chimney", "Walls", "RoofLeft"]

function Part(props) {
  const gltf = useLoader(GLTFLoader, "/models/cabin.glb")
  const graph = useGraph(() => gltf().scene)
  const part = () => graph().nodes[props.name]

  return (
    <mesh
      geometry={part().geometry}
      material={part().material}
      rotation={part().rotation.toArray().slice(0, 3)}
      dispose={null}
    />
  )
}

export default function App() {
  const [name, setName] = createSignal("Door")

  return (
    <>
      <Canvas fallback="webgl2" background="#e3edf4">
        <Day />
        <group rotation={[0.3, 0.6, 0]} scale={2}>
          <Part name={name()} />
        </group>
      </Canvas>
      <Panel>
        <For each={names}>
          {(each) => (
            <Button on={name() === each} onClick={() => setName(each)}>
              {each}
            </Button>
          )}
        </For>
      </Panel>
    </>
  )
}
