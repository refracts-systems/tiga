import { createSignal, For } from "solid-js"
import { createResourceCache, useResource } from "solid-tiga/resource"
import { Canvas } from "@solid-tiga/web"
import { SRGBColorSpace, TextureLoader } from "three"
import { Button, Note, Panel } from "../../scenes/controls.jsx"

const textures = createResourceCache({
  async load(name) {
    const texture = await new TextureLoader().loadAsync(
      `/textures/${name}.svg`,
    )
    texture.colorSpace = SRGBColorSpace
    return texture
  },
})

function Crate(props) {
  const map = useResource(textures, () => props.name)
  return (
    <mesh position={props.position} rotation={[0.4, 0.6, 0]}>
      <boxGeometry args={[1.1, 1.1, 1.1]} />
      <meshBasicMaterial map={map()} />
    </mesh>
  )
}

export default function App() {
  const [spots, setSpots] = createSignal([-1.7, 0, 1.7])
  const [name, setName] = createSignal("wood")

  return (
    <>
      <Canvas fallback="webgl2" background="#e3edf4">
        <For each={spots()}>
          {(x) => <Crate name={name()} position={[x, 0, 0]} />}
        </For>
      </Canvas>
      <Panel>
        <Button
          onClick={() => setName(name() === "wood" ? "ice" : "wood")}
        >
          Swap the texture
        </Button>
        <Button onClick={() => setSpots((list) => list.slice(1))}>
          Remove a crate
        </Button>
        <Note>{spots().length} crates, one texture</Note>
      </Panel>
    </>
  )
}
