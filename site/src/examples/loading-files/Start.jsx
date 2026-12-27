import { useLoader } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { SRGBColorSpace, TextureLoader } from "three"

function picture(texture) {
  texture.colorSpace = SRGBColorSpace // it holds colours, not numbers
  return texture
}

function Crate() {
  const wood = useLoader(TextureLoader, "/textures/wood.svg")

  return (
    <mesh rotation={[0.4, 0.6, 0]}>
      <boxGeometry args={[2, 2, 2]} />
      <meshBasicMaterial map={picture(wood())} />
    </mesh>
  )
}

export default function App() {
  return (
    <Canvas fallback="webgl2" background="#e3edf4">
      <Crate />
    </Canvas>
  )
}
