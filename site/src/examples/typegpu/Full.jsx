import { createSignal } from "solid-js"
import { T, useThree } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { MeshLambertMaterial } from "three"
import { Snowflake } from "../../scenes/snowflake.jsx"
import { Button, Panel, Slider } from "../../scenes/controls.jsx"

/** Fits 11 units into the view, on a phone and on a wide screen. */
function Fit(props) {
  const { viewport } = useThree()
  return (
    <group
      position={[0, viewport().height * 0.06, 0]}
      rotation={[-0.5, 0, 0]}
      scale={Math.min(viewport().width, viewport().height) / 11}
    >
      {props.children}
    </group>
  )
}

export default function App() {
  const [water, setWater] = createSignal(0.5)
  const [thaw, setThaw] = createSignal(false)
  const [breath, setBreath] = createSignal([0, 0, 0])

  function blow({ point, eventObject }) {
    const { x, y } = eventObject.worldToLocal(point.clone())
    const far = Math.max(1, Math.hypot(x, y) / 5)
    setBreath([x / 5 / far, y / 5 / far, 1])
  }

  return (
    <>
      <Canvas
        background="#0d4f7c"
        camera={{ position: [0, 0, 20], fov: 35 }}
        shadows
        flat
      >
        <ambientLight color="#74bfe8" intensity={0.9} />
        <directionalLight
          position={[-9, 9, 6]}
          intensity={3.4}
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-11}
          shadow-camera-right={11}
          shadow-camera-top={11}
          shadow-camera-bottom={-11}
        />
        <directionalLight
          position={[9, -4, 1.5]}
          color="#ffa040"
          intensity={2}
        />
        <Fit>
          <Snowflake water={water()} thaw={thaw()} breath={breath()} />
          <mesh
            onPointerMove={blow}
            onPointerLeave={() => setBreath([0, 0, 0])}
          >
            <planeGeometry args={[60, 60]} />
            <meshBasicMaterial colorWrite={false} depthWrite={false} />
          </mesh>
          <mesh position={[0, 0, -1.4]} receiveShadow>
            <planeGeometry args={[60, 60]} />
            <T is={MeshLambertMaterial} color="#0d4f7c" />
          </mesh>
        </Fit>
      </Canvas>
      <Panel>
        <Slider
          label="water in the air"
          min={0.3}
          max={0.8}
          step={0.05}
          value={water()}
          onInput={setWater}
        />
        <Button onClick={() => setThaw(!thaw())}>
          {thaw() ? "Freeze" : "Thaw"}
        </Button>
      </Panel>
    </>
  )
}
