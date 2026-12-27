import { createSignal } from "solid-js"
import { createPortal } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { Group } from "three"
import { Day } from "../../scenes/day.jsx"
import { Button, Panel } from "../../scenes/controls.jsx"

const left = new Group()
const right = new Group()

function Ball(props) {
  createPortal(
    () => (
      <mesh position={[0, 0.75, 0]}>
        <sphereGeometry args={[0.55, 32, 16]} />
        <meshStandardMaterial color="#c98d5a" />
      </mesh>
    ),
    () => props.on,
  )
  return null
}

function Stand(props) {
  return (
    <primitive object={props.group} position={props.position}>
      <mesh rotation={[0, 0.5, 0]}>
        <boxGeometry args={[1.4, 0.4, 1.4]} />
        <meshStandardMaterial
          color={props.lit ? "#2387bc" : "#9cc3d8"}
        />
      </mesh>
    </primitive>
  )
}

export default function App() {
  const [host, setHost] = createSignal(left)

  return (
    <>
      <Canvas fallback="webgl2" background="#e3edf4">
        <Day />
        <group rotation={[0.35, 0, 0]}>
          <Stand
            group={left}
            lit={host() === left}
            position={[-1.4, -0.5, 0]}
          />
          <Stand
            group={right}
            lit={host() === right}
            position={[1.4, -0.5, 0]}
          />
          <Ball on={host()} />
        </group>
      </Canvas>
      <Panel>
        <Button onClick={() => setHost(host() === left ? right : left)}>
          Move the ball
        </Button>
      </Panel>
    </>
  )
}
