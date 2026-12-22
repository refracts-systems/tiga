// The documented TSX, checked as an app sees it: against the built packages'
// .d.ts files, with none of the repo's path aliases. `pnpm build` in this
// folder's parent runs it, so CI does too. Nothing here is bundled.
import { createSignal } from "solid-js"
import { invalidateOn, Plugins, T, useFrame, type TigaPlugin } from "solid-tiga"
import { Canvas } from "@solid-tiga/web"
import { Editor } from "@solid-tiga/web/editor"
import { connectMcp } from "@solid-tiga/web/mcp"
import { TorusGeometry, type EventDispatcher, type Mesh } from "three"

const log: TigaPlugin = { name: "log", setup: () => ({ cleanup() {} }) }

export function Spin() {
  const [on] = createSignal(true)
  let mesh: Mesh | undefined
  useFrame(
    ({ delta }) => {
      if (mesh) mesh.rotation.y += delta
    },
    { name: "spin", running: on },
  )
  return (
    <mesh ref={(node) => (mesh = node.object as Mesh)} position={[0, 1, 0]} castShadow>
      <T is={TorusGeometry} args={[1, 0.3]} />
      <meshStandardMaterial color="orange" />
    </mesh>
  )
}

export function Controls(props: { controls: EventDispatcher<{ change: object }> }) {
  invalidateOn(props.controls)
  return null
}

export const Scene = () => (
  <Canvas background="#14161c" fallback="webgl2" loading={<group />}>
    <Editor hot={import.meta.hot}>
      <Plugins use={[log]}>
        <Spin />
      </Plugins>
    </Editor>
  </Canvas>
)

if (import.meta.hot) connectMcp(import.meta.hot)
