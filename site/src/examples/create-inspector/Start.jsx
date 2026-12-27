import { createSignal } from "solid-js"
import { createInspector, Plugins } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { Cabin, Night } from "../../scenes/cabin.jsx"
import { Button, Note, Panel } from "../../scenes/controls.jsx"

const inspector = createInspector()

function print(node, depth = 0) {
  const place = node.attach ? `${node.attach}: ` : ""
  const own = `${"  ".repeat(depth)}${place}${node.type} #${node.id}`
  return [
    own,
    ...node.children.flatMap((child) => print(child, depth + 1)),
  ]
}

export default function App() {
  const [text, setText] = createSignal("Read the scene as data.")

  return (
    <>
      <Canvas
        fallback="webgl2"
        background="#0f2a4d"
        camera={{ position: [0, 0.6, 8], fov: 40 }}
      >
        <Plugins use={[inspector.plugin]}>
          <Night>
            <Cabin lit />
          </Night>
        </Plugins>
      </Canvas>
      <Panel>
        <Button
          onClick={() => setText(print(inspector.tree()).join("\n"))}
        >
          Read the tree
        </Button>
        <Note lines>{text()}</Note>
      </Panel>
    </>
  )
}
