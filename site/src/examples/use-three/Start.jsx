import { createSignal } from "solid-js"
import { useFrame, useThree } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { Note, Panel } from "../../scenes/controls.jsx"

function Backdrop(props) {
  const three = useThree()
  const { size, viewport } = three

  useFrame(
    () => {
      const { width, height } = size()
      const units = [viewport().width, viewport().height]
      props.onRead(
        [
          `backend   ${three.backend}`,
          `size      ${Math.round(width)} × ${Math.round(height)} px`,
          `viewport  ${units.map((n) => n.toFixed(2)).join(" × ")} units`,
          `dpr       ${viewport().dpr}`,
        ].join("\n"),
      )
    },
    { autoInvalidate: false },
  )

  return (
    <mesh scale={[viewport().width - 0.4, viewport().height - 0.4, 1]}>
      <planeGeometry />
      <meshBasicMaterial color="#abc9d9" />
    </mesh>
  )
}

export default function App() {
  const [text, setText] = createSignal("Starting")

  return (
    <>
      <Canvas fallback="webgl2" background="#e3edf4">
        <Backdrop onRead={setText} />
      </Canvas>
      <Panel>
        <Note lines>{text()}</Note>
      </Panel>
    </>
  )
}
