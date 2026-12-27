import { createSignal } from "solid-js"
import { Canvas } from "@solid-tiga/web"
import { Button, Panel } from "../../scenes/controls.jsx"

export default function App() {
  const [sharp, setSharp] = createSignal(true)
  const [shadows, setShadows] = createSignal(true)
  const [flat, setFlat] = createSignal(false)

  return (
    <>
      <Canvas
        fallback="webgl2"
        background="#e3edf4"
        camera={{ position: [0, 0, 7], fov: 40 }}
        dpr={sharp() ? [1, 2] : 0.25}
        shadows={shadows()}
        flat={flat()}
      >
        <ambientLight intensity={0.8} />
        <directionalLight
          position={[-3, 5, 4]}
          intensity={3}
          castShadow
        />
        <group rotation={[0.5, 0.5, 0]}>
          <mesh position={[0, 0.35, 0]} castShadow>
            <boxGeometry args={[1.5, 1.5, 1.5]} />
            <meshStandardMaterial color="#e08a3c" />
          </mesh>
          <mesh position={[0, -0.5, 0]} receiveShadow>
            <boxGeometry args={[6, 0.2, 5]} />
            <meshStandardMaterial color="#ffffff" />
          </mesh>
        </group>
      </Canvas>
      <Panel>
        <Button on={sharp()} onClick={() => setSharp(!sharp())}>
          Sharp
        </Button>
        <Button on={shadows()} onClick={() => setShadows(!shadows())}>
          Shadows
        </Button>
        <Button on={flat()} onClick={() => setFlat(!flat())}>
          Flat colours
        </Button>
      </Panel>
    </>
  )
}
