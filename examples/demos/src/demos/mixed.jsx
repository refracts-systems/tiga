// Demo 4: DOM and Tiga in one file. @solid-tiga/vite compiles <ul>, <button>
// and <svg> for @solidjs/web and <mesh> and <sphereGeometry> for solid-tiga.
// Both halves read the same signal, with no bridge or event bus between them.
import { createSignal, For } from "solid-js"

const bodies = [
  { name: "Ember", color: "#eb5757", radius: 0.55 },
  { name: "Tide", color: "#2d9cdb", radius: 0.8 },
  { name: "Moss", color: "#27ae60", radius: 0.65 },
  { name: "Dune", color: "#f2c94c", radius: 0.45 },
]

const [selected, setSelected] = createSignal("Tide")

export const id = "mixed"
export const title = "DOM and Tiga in one file"
export const summary =
  "The list on the right and the spheres share one signal. This file holds HTML, SVG and three.js tags, and the Vite plugin routes each tag to its renderer."

export function Scene() {
  return (
    <group>
      <For each={bodies}>
        {(body, index) => (
          <mesh
            position={[
              (index() - (bodies.length - 1) / 2) * 2,
              selected() === body.name ? 0.5 : 0,
              0,
            ]}
            scale={selected() === body.name ? 1.25 : 1}
          >
            <sphereGeometry args={[body.radius, 48, 24]} />
            <meshStandardMaterial
              color={body.color}
              emissive={body.color}
              emissiveIntensity={selected() === body.name ? 0.35 : 0}
              roughness={0.5}
            />
          </mesh>
        )}
      </For>
    </group>
  )
}

export function Panel() {
  return (
    <div class="controls">
      <ul class="bodies">
        <For each={bodies}>
          {(body) => (
            <li>
              <button
                type="button"
                aria-pressed={selected() === body.name}
                onClick={() => setSelected(body.name)}
              >
                <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                  <circle cx="7" cy="7" r="6" fill={body.color} />
                </svg>
                {body.name}
              </button>
            </li>
          )}
        </For>
      </ul>
    </div>
  )
}
