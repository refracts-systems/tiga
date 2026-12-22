/** @jsxImportSource @solidjs/web */
// A DOM file that holds a <Canvas>: its tags take @solidjs/web's types.
import { Canvas } from "@solid-tiga/web"
import { Spin } from "./scene"

export const Page = () => (
  <main>
    <Canvas aria-label="A spinning torus">
      <Spin />
    </Canvas>
  </main>
)
