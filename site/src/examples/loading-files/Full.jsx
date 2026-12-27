import { createSignal, Errored } from "solid-js"
import { useGraph, useLoader } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { Ground, Parts } from "../../scenes/parts.jsx"
import { Button, Note, Panel } from "../../scenes/controls.jsx"

function Model(props) {
  const gltf = useLoader(GLTFLoader, () => props.url)
  const graph = useGraph(() => gltf().scene)

  return <Parts nodes={graph().nodes} />
}

export default function App() {
  const [url, setUrl] = createSignal("/models/cabin.glb")
  const [problem, setProblem] = createSignal("")

  function open(next) {
    setProblem("")
    setUrl(next)
  }

  return (
    <>
      <Canvas
        fallback="webgl2"
        background="#e3edf4"
        camera={{ position: [0, 0.4, 7], fov: 38 }}
      >
        <Ground>
          <Errored
            fallback={(error, reset) => {
              queueMicrotask(() => setProblem(error().message))
              return (
                <Broken
                  onClick={() => (open("/models/cabin.glb"), reset())}
                />
              )
            }}
          >
            <Model url={url()} />
          </Errored>
        </Ground>
      </Canvas>
      <Panel>
        <Button onClick={() => open("/models/missing.glb")}>
          Load a missing file
        </Button>
        <Note>
          {problem()
            ? "It failed. Click the red block to load the cabin."
            : "Click a part."}
        </Note>
      </Panel>
    </>
  )
}

function Broken(props) {
  return (
    <mesh position={[0, 0.75, 0]} onClick={props.onClick}>
      <boxGeometry args={[1.5, 1.5, 1.5]} />
      <meshStandardMaterial color="#c2483d" />
    </mesh>
  )
}
