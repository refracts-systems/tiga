import { For } from "solid-js"
import { render } from "@solidjs/web"
import { Canvas } from "@solid-tiga/web"

const positions = [
  [-2, 1, 0],
  [0, 1, 0],
  [2, 1, 0],
  [-2, -1, 0],
  [0, -1, 0],
  [2, -1, 0],
]

function push(kind, pointerType) {
  const t = performance.now()
  const el = document.getElementById("hud")
  const prev = (el?.textContent ?? "").split("\n").slice(1).filter(Boolean)
  const next = [`${t.toFixed(0)} ${kind} ${pointerType}`, ...prev].slice(0, 12)
  if (el) {
    el.textContent = ["touch vs mouse — tap boxes; compare pointerType", ...next.slice(0, 8)].join(
      "\n",
    )
  }
}

function Scene() {
  return (
    <>
      <ambientLight intensity={0.9} />
      <For each={positions}>
        {(position, i) => (
          <mesh
            position={position}
            onPointerDown={(e) => {
              push("down", e.pointerType)
              e.stopPropagation()
            }}
            onClick={(e) => push("click", e.pointerType)}
          >
            <boxGeometry args={[1.2, 1.2, 1.2]} />
            <meshBasicMaterial color={i() % 2 ? "#56ccf2" : "#eb5757"} />
          </mesh>
        )}
      </For>
    </>
  )
}

document.getElementById("hud").textContent =
  "touch vs mouse — tap / click boxes; note pointerType in the log"

render(
  () => (
    <Canvas style={{ width: "100%", height: "100%" }} camera={{ position: [0, 0, 8], fov: 50 }}>
      <Scene />
    </Canvas>
  ),
  document.getElementById("app"),
)
