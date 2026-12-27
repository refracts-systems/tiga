import { Canvas } from "@solid-tiga/web"

/** `<App><Ride /></App>` draws either version of the ride. */
export default function App(props) {
  return (
    <Canvas
      fallback="webgl2"
      shadows
      background="#e3edf4"
      camera={{ position: [0, 0, 7], fov: 38 }}
    >
      <ambientLight color="#7fa5d8" intensity={1} />
      <directionalLight
        color="#cfe3ff"
        position={[-3, 6, 5]}
        intensity={2}
        castShadow
      />
      {props.children}
    </Canvas>
  )
}
