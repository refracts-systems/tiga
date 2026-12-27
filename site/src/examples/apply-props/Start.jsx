import { applyProps, useThree } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { Day } from "../../scenes/day.jsx"

const looks = [
  { scale: 1.25, "material-color": "#c98d5a" },
  { scale: [1, 1.5, 1], "material-color": "#0d4f7c" },
  { scale: 1, "material-color": "#2387bc" },
]

function Block() {
  const three = useThree()
  let next = 0
  return (
    <mesh
      rotation={[0.4, 0.6, 0]}
      onClick={(event) => {
        applyProps(event.object, looks[next++ % looks.length])
        three.invalidate()
      }}
    >
      <boxGeometry args={[1.8, 1.8, 1.8]} />
      <meshStandardMaterial color="#2387bc" />
    </mesh>
  )
}

export default function App() {
  return (
    <Canvas fallback="webgl2" background="#e3edf4">
      <Day />
      <Block />
    </Canvas>
  )
}
