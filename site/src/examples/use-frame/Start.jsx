import { createSignal } from "solid-js"
import { useFrame } from "solid-tiga"
import { Slab, Snow } from "../../scenes/slab.jsx"

export default function Ride() {
  const [way, setWay] = createSignal(0)
  const running = () => way() < 1

  useFrame(
    ({ delta }) => {
      setWay((w) => Math.min(1, w + delta / 3))
    },
    { running },
  )

  return (
    <>
      <Slab position={[0, 2 * way() - 1, 0]} />
      <Snow />
    </>
  )
}
