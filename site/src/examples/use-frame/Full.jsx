import { createSignal } from "solid-js"
import { useFrame, useThree } from "solid-tiga"
import { Hill, Sled, Tracks, follow } from "../../scenes/hill.jsx"

export default function Ride() {
  const [way, setWay] = createSignal(0)
  const running = () => way() < 1

  useFrame(
    ({ delta }) => {
      setWay((w) => Math.min(1, w + delta / 3))
    },
    { running },
  )

  const three = useThree()
  useFrame(() => follow(three.camera, way()), {
    phase: "late",
    autoInvalidate: false,
  })

  return (
    <Hill>
      <Tracks until={way()} />
      <Sled at={way()} />
    </Hill>
  )
}
