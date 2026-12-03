// Demo 3: a shared texture through solid-tiga/resource. Every box asks the
// cache for the same key; the image loads once and all boxes share one texture.
// While it loads, <Loading> shows a wireframe stand-in. The texture is disposed
// one microtask after the last box that holds it goes, and switching the
// pattern keeps the old texture on screen until the new one has landed.
import { createSignal, For, isPending, latest, Loading, onSettled } from "solid-js"
import { createResourceCache, useResource } from "solid-tiga/resource"
import { SRGBColorSpace, TextureLoader } from "three"

const patterns = ["checker", "stripes", "dots"]
// Long enough to see the fallback; the files themselves come from the dev server.
const delay = 700

const cache = createResourceCache({
  load: async (pattern) => {
    await new Promise((resolve) => setTimeout(resolve, delay))
    const texture = await new TextureLoader().loadAsync(
      `${import.meta.env.BASE_URL}textures/${pattern}.svg`,
    )
    texture.colorSpace = SRGBColorSpace
    return texture
  },
})

const [count, setCount] = createSignal(3)
const [pattern, setPattern] = createSignal("checker")
const slots = () => Array.from({ length: count() }, (_, i) => i)

export const id = "texture"
export const title = "Shared texture"
export const summary =
  "Boxes share one texture from a ref-counted cache. It loads once, shows a fallback while pending, and is disposed when the last box that holds it goes."

function TexturedBox(props) {
  const map = useResource(cache, () => pattern())
  return (
    <mesh position={[(props.index - (count() - 1) / 2) * 1.3, 0, 0]} rotation={[0.4, 0.6, 0]}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial map={map()} />
    </mesh>
  )
}

function Pending() {
  return (
    <mesh rotation={[0.4, 0.6, 0]}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial color="#5b6170" wireframe />
    </mesh>
  )
}

export function Scene() {
  return (
    <Loading fallback={<Pending />}>
      <For each={slots()}>{(slot) => <TexturedBox index={slot} />}</For>
    </Loading>
  )
}

export function Panel() {
  const [stats, setStats] = createSignal("")
  // The cache is plain JavaScript, not reactive, so the panel samples it.
  onSettled(() => {
    const timer = setInterval(() => {
      const refs = patterns.map((name) => `${name} ${cache.refs(name)}`).join(", ")
      const { loads, hits, disposed } = cache.stats
      setStats(`refs: ${refs}. loads ${loads}, hits ${hits}, disposed ${disposed}.`)
    }, 100)
    return () => clearInterval(timer)
  })
  return (
    <div class="controls">
      <div class="buttons">
        <button type="button" onClick={() => setCount((n) => Math.min(6, n + 1))}>
          Add box
        </button>
        <button type="button" onClick={() => setCount((n) => Math.max(0, n - 1))}>
          Remove box
        </button>
      </div>
      <div class="buttons" role="radiogroup" aria-label="Pattern">
        <For each={patterns}>
          {(name) => (
            <button
              type="button"
              role="radio"
              aria-checked={latest(pattern) === name}
              onClick={() => setPattern(name)}
            >
              {name}
            </button>
          )}
        </For>
      </div>
      <p aria-live="polite">
        {isPending(() => pattern())
          ? `Loading ${latest(pattern)}; the boxes keep the old texture until it lands.`
          : `Showing ${pattern()}.`}
      </p>
      <p data-testid="cache">{stats()}</p>
    </div>
  )
}
