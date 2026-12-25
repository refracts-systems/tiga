/** @jsxImportSource @solidjs/web */
import { createSignal, Errored, For, onSettled } from "solid-js"
import { render } from "@solidjs/web"
import { Canvas, clearGpuResets } from "@solid-tiga/web"
import { Scene } from "./Scene.tsx"
import * as s from "./state.ts"

const inks = ["#1f3a5f", "#22252b", "#2f6b4f", "#7a2f4b"]

function Slider(props: {
  label: string
  value: number
  min?: number
  max?: number
  step?: number
  onInput: (value: number) => void
}) {
  return (
    <label class="row">
      <span>{props.label}</span>
      <input
        type="range"
        min={props.min ?? 0}
        max={props.max ?? 1}
        step={props.step ?? 0.01}
        value={props.value}
        onInput={(event) => props.onInput(Number(event.currentTarget.value))}
      />
      <output>{props.max ? props.value.toLocaleString("en") : props.value.toFixed(2)}</output>
    </label>
  )
}

function Panel() {
  const [rate, setRate] = createSignal(0)
  onSettled(() => {
    let last = s.counters.steps
    const timer = setInterval(() => {
      setRate(s.counters.steps - last)
      last = s.counters.steps
    }, 1000)
    return () => clearInterval(timer)
  })
  let next = 3
  return (
    <aside>
      <h1>Paper birds</h1>
      <p>Move the pointer over the sky. The birds keep away from your kite and from the towers.</p>
      <Slider
        label="Birds"
        value={s.birds()}
        min={500}
        max={s.maxBirds}
        step={500}
        onInput={s.setBirds}
      />
      <Slider label="Separation" value={s.separation()} onInput={s.setSeparation} />
      <Slider label="Alignment" value={s.alignment()} onInput={s.setAlignment} />
      <Slider label="Cohesion" value={s.cohesion()} onInput={s.setCohesion} />
      <div class="buttons">
        <For each={inks}>
          {(hex) => (
            <button
              type="button"
              class="swatch"
              aria-label={`ink ${hex}`}
              aria-pressed={s.ink() === hex ? "true" : "false"}
              style={{ background: hex }}
              onClick={() => s.setInk(hex)}
            />
          )}
        </For>
      </div>
      <div class="buttons">
        <button type="button" onClick={() => s.setFlying((on) => !on)}>
          {s.flying() ? "Pause" : "Fly"}
        </button>
        <button
          type="button"
          disabled={s.towers().length >= s.maxTowers}
          onClick={() => {
            const id = next++
            s.setTowers((list) => [
              ...list,
              {
                id,
                x: ((id * 5.3) % 24) - 12,
                z: -((id * 2.1) % 6),
                radius: 1 + (id % 3) * 0.3,
                height: 5 + ((id * 3.7) % 6),
              },
            ])
          }}
        >
          Add a tower
        </button>
        <button
          type="button"
          disabled={s.towers().length === 0}
          onClick={() => s.setTowers((list) => list.slice(0, -1))}
        >
          Remove a tower
        </button>
      </div>
      <p class="note" data-testid="rate">
        Simulation steps per second: {rate()}
      </p>
    </aside>
  )
}

function App() {
  return (
    <main>
      <div class="stage">
        <Errored
          fallback={(error, reset) => (
            <div class="failure">
              <p>{String((error() as Error)?.message ?? error())}</p>
              <button
                type="button"
                onClick={() => {
                  clearGpuResets()
                  reset()
                }}
              >
                Try again
              </button>
            </div>
          )}
        >
          <Canvas
            camera={{ position: [0, 6, 19], fov: 50 }}
            background="#f3e7cf"
            shadows
            flat
            aria-label="Paper birds between towers"
          >
            <Scene />
          </Canvas>
        </Errored>
      </div>
      <Panel />
    </main>
  )
}

render(() => <App />, document.getElementById("app")!)
