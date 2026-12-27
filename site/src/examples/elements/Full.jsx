import { createSignal, Show } from "solid-js"
import { T } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { CanvasTexture, SRGBColorSpace } from "three"
import { stripes } from "../../scenes/stripes.jsx"
import { Button, Panel } from "../../scenes/controls.jsx"

export default function App() {
  const [dressed, setDressed] = createSignal(true)

  return (
    <>
      <Canvas fallback="webgl2" background="#e3edf4">
        <ambientLight intensity={1.5} />
        <directionalLight position={[-3, 6, 5]} intensity={2} />
        <group rotation-y={0.6}>
          <mesh position-x={-1.1}>
            <boxGeometry args={[1.6, 1.6, 1.6]} />
            <meshStandardMaterial color="#ffffff" />
            <Show when={dressed()}>
              <T
                is={CanvasTexture}
                args={[stripes()]}
                attach="material.map"
                colorSpace={SRGBColorSpace}
              />
            </Show>
          </mesh>
          <mesh position-x={1.1}>
            <sphereGeometry args={[0.9, 32, 16]} />
            <meshStandardMaterial color="#c98d5a" />
          </mesh>
        </group>
      </Canvas>
      <Panel>
        <Button onClick={() => setDressed(!dressed())}>
          {dressed() ? "Remove the texture" : "Attach the texture"}
        </Button>
      </Panel>
    </>
  )
}
