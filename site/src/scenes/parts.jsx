import { createSignal, For, onCleanup, untrack } from "solid-js"

/** Each named mesh of a model. Click one to light that part alone. */
export function Parts(props) {
  const meshes = () => Object.values(props.nodes).filter((node) => node.isMesh)
  return <For each={meshes()}>{(mesh) => <Part mesh={mesh} />}</For>
}

function Part(props) {
  const [lit, setLit] = createSignal(false)
  // A row of <For> keeps its mesh for life, so one read is enough.
  const mesh = untrack(() => props.mesh)
  // Its own copy, so that lighting this part leaves the loaded file alone.
  const material = mesh.material.clone()
  onCleanup(() => material.dispose())
  return (
    <mesh
      geometry={mesh.geometry}
      material={material}
      position={mesh.position.toArray()}
      rotation={mesh.rotation.toArray().slice(0, 3)}
      dispose={null}
      material-emissive={lit() ? "#c26a1d" : "#000000"}
      onClick={(event) => {
        event.stopPropagation()
        setLit(!lit())
      }}
      castShadow
    />
  )
}

/** Light and a snowy floor, turned a little to the side. */
export function Ground(props) {
  return (
    <>
      <ambientLight intensity={1.6} />
      <directionalLight position={[-3, 6, 5]} intensity={2.4} />
      <group position={[0, -1.2, 0]} rotation={[0, -0.45, 0]}>
        <mesh position={[0, -0.1, 0]}>
          <boxGeometry args={[30, 0.2, 12]} />
          <meshStandardMaterial color="#ffffff" />
        </mesh>
        {props.children}
      </group>
    </>
  )
}
