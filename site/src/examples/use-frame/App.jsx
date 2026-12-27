import { Canvas } from "@solid-tiga/web"

/** `<App><Ride /></App>` draws either version of the ride. */
export default function App(props) {
  return (
    <Canvas
      fallback="webgl2"
      background="#0b1d3a"
      camera={{ position: [0, 0, 6], fov: 38 }}
    >
      <ambientLight color="#7fa5d8" intensity={1} />
      <directionalLight
        color="#cfe3ff"
        position={[-3, 6, 5]}
        intensity={2}
      />
      {props.children}
    </Canvas>
  )
}
