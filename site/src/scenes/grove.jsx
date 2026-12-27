import { For } from "solid-js"
import { T, useFrame, useThree } from "solid-tiga"
import { ConeGeometry, CylinderGeometry, Vector3 } from "three"

/** One fir for each entry of `trees`. The one named by `near` stands out. */
export function Grove(props) {
  return (
    <>
      <ambientLight intensity={1.6} />
      <directionalLight position={[-3, 6, 5]} intensity={2.4} />
      <mesh position={[0, -1.4, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[60, 60]} />
        <meshStandardMaterial color="#ffffff" />
      </mesh>
      <For each={props.trees}>
        {(tree) => (
          <Fir
            tree={tree}
            near={props.near === tree}
            onNear={props.onNear}
            onCut={() => props.onCut(tree)}
          />
        )}
      </For>
    </>
  )
}

function Fir(props) {
  const three = useThree()
  const top = new Vector3()
  // The label is a page tag, so it is moved with CSS, in each picture that is drawn.
  useFrame(
    () => {
      const { x, height, label } = props.tree
      if (!label) return
      const { width, height: tall } = three.size()
      top.set(x, height * 2.1 - 1.2, 0).project(three.camera)
      const left = (top.x / 2 + 0.5) * width
      label.style.transform = `translate(${left}px, ${(0.5 - top.y / 2) * tall}px) translate(-50%, -100%)`
    },
    { phase: "late", autoInvalidate: false, name: "label" },
  )
  return (
    <group
      position={[props.tree.x, -1.4, 0]}
      scale={props.tree.height}
      onPointerEnter={() => props.onNear(props.tree)}
      onPointerLeave={() => props.onNear()}
      onClick={() => props.onCut()}
    >
      <mesh position={[0, 0.15, 0]}>
        <T is={CylinderGeometry} args={[0.1, 0.12, 0.3, 6]} />
        <meshStandardMaterial color="#7d5233" />
      </mesh>
      <For each={[0, 1, 2]}>
        {(i) => (
          <mesh position={[0, 0.6 + i * 0.45, 0]}>
            <T is={ConeGeometry} args={[0.62 - i * 0.15, 0.75, 7]} />
            <meshStandardMaterial color={props.near ? "#c98d5a" : "#1c5a6b"} flatShading />
          </mesh>
        )}
      </For>
    </group>
  )
}
