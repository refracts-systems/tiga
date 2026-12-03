// One file, two renderers: the <div> and <svg> compile for @solidjs/web, the
// scene compiles for Tiga. Plain .jsx so tsc does not type the DOM tags
// against Tiga's JSX namespace.
import { createSignal } from "solid-js"
import { render as renderDom } from "@solidjs/web"
import { render, rootOf } from "solid-tiga"
import { Scene } from "three"

const [size, setSize] = createSignal(1)

function Box() {
  return (
    <mesh position={[0, size(), 0]}>
      <boxGeometry args={[size(), size(), size()]} />
      <meshBasicMaterial color="orange" />
    </mesh>
  )
}

renderDom(
  () => (
    <div class="hud">
      <button onClick={() => setSize(size() + 1)}>grow</button>
      <svg width="10" height="10">
        <path d="M0 0L10 10" />
      </svg>
    </div>
  ),
  document.getElementById("app"),
)

render(() => <Box />, rootOf(new Scene()))
