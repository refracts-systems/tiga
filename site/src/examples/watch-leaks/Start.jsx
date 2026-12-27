import { createSignal, onCleanup, Show } from "solid-js"
import { useThree, watchLeaks } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { BoxGeometry } from "three"
import { Day } from "../../scenes/day.jsx"
import { Button, Note, Panel } from "../../scenes/controls.jsx"

function Leaky() {
  const geometry = new BoxGeometry(2, 2, 2) // built here, never freed
  return (
    <mesh geometry={geometry} rotation={[0.4, 0.6, 0]}>
      <meshStandardMaterial color="#2387bc" />
    </mesh>
  )
}

function Watch(props) {
  const watcher = watchLeaks({ scene: useThree().scene, grace: 200 })
  const timer = setInterval(() => {
    for (const leak of watcher.check().leaks) props.onLeak(leak)
  }, 300)
  onCleanup(() => {
    clearInterval(timer)
    watcher.stop()
  })
  return null
}

export default function App() {
  const [visible, setVisible] = createSignal(true)
  const [found, setFound] = createSignal([])

  return (
    <>
      <Canvas fallback="webgl2" background="#e3edf4">
        <Day />
        <Show when={visible()}>
          <Leaky />
        </Show>
        <Watch
          onLeak={(leak) =>
            setFound((list) => [
              ...list,
              `${leak.type}, held by ${leak.heldBy}`,
            ])
          }
        />
      </Canvas>
      <Panel>
        <Button onClick={() => setVisible(!visible())}>
          {visible() ? "Remove the block" : "Bring it back"}
        </Button>
        <Note lines>
          {found().slice(-4).join("\n") || "No leaks yet."}
        </Note>
      </Panel>
    </>
  )
}
