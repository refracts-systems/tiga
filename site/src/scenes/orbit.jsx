import { onCleanup } from "solid-js"
import { invalidateOn, useFrame, useThree } from "solid-tiga"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"

/** Drag to turn, scroll to zoom. The canvas rests while the camera does. */
export function Orbit() {
  const three = useThree()
  const controls = new OrbitControls(three.camera)
  controls.enableDamping = true

  invalidateOn(controls)
  useFrame(
    () => {
      const element = three.renderer.domElement
      if (!controls.domElement) controls.connect(element)
      controls.update()
    },
    { autoInvalidate: false },
  )
  onCleanup(() => controls.domElement && controls.dispose())
  return null
}
