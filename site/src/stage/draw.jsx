import { render } from "@solidjs/web"
import { createSignal, Errored, For } from "solid-js"
import { connect } from "./canvas.jsx"

/** Draws `App`, with `Scene` inside when there is one, into `view`. Returns a stop function. */
export async function draw(view, App, Scene, on) {
  await connect(on)
  const [run, setRun] = createSignal(0)
  // Solid empties the element it rendered into, and the still has to stay.
  const place = document.createElement("div")
  view.append(place)
  const unmount = render(
    () => (
      <Errored
        fallback={(error) => {
          on.fail(String(error()))
          return null
        }}
      >
        <App>{Scene && <For each={[run()]}>{() => <Scene />}</For>}</App>
      </Errored>
    ),
    place,
  )
  const stop = () => {
    unmount()
    place.remove()
  }
  return { stop, again: () => setRun((n) => n + 1) }
}
