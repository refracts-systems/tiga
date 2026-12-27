import { createSignal, onCleanup, onSettled } from "solid-js"
import { useFrame, useThree } from "solid-tiga"

export const spots = Array.from({ length: 28 }, (_, i) => ({
  position: [((i % 7) - 3) * 1.15, 1.75 - Math.floor(i / 7) * 1.15, 0],
  // Seconds to wait when all melt: a wave from the top left.
  wait: ((i % 7) + Math.floor(i / 7)) * 0.09,
}))

/**
 * A block with its own geometry and material. It melts in half a second: at once
 * when you click it, or in its turn when `melt` is set.
 */
export function Block(props) {
  const [melted, setMelted] = createSignal(0)
  const [clicked, setClicked] = createSignal(false)
  const [waited, setWaited] = createSignal(0)
  const melting = () => clicked() || (props.melt && waited() >= props.spot.wait)
  let gone = false
  useFrame(
    ({ delta }) => {
      if (!melting()) return setWaited((seconds) => seconds + delta)
      const next = Math.min(1, melted() + delta * 2)
      setMelted(next)
      if (next === 1 && !gone) {
        gone = true
        props.onGone()
      }
    },
    { running: () => clicked() || props.melt },
  )
  const left = () => 1 - melted()
  return (
    <mesh
      position={[
        props.spot.position[0],
        props.spot.position[1] - melted() * 0.45,
        props.spot.position[2],
      ]}
      rotation={[0.3, 0.5, 0]}
      scale={[1 + melted() * 0.4, Math.max(0.02, left()), 1 + melted() * 0.4]}
      onClick={() => setClicked(true)}
    >
      <boxGeometry args={[0.85, 0.85, 0.85]} />
      <meshStandardMaterial color={melting() ? "#74bfe8" : "#2387bc"} />
    </mesh>
  )
}

/** Reads how many geometries the renderer holds, four times a second. */
export function Memory(props) {
  const three = useThree()
  let timer
  onSettled(() => {
    timer = setInterval(() => {
      const memory = three.renderer?.info.memory
      if (memory) props.onCount(memory.geometries)
    }, 250)
  })
  onCleanup(() => clearInterval(timer))
  return null
}
