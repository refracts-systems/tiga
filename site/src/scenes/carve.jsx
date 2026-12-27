import { createEffect } from "solid-js"
import { T, useThree } from "solid-tiga"
import { CircleGeometry, InstancedMesh, Matrix4 } from "three"

const most = 6000

/** Two peaks and a sun, as the first visitor left them. */
function* sketch() {
  const ridge = [
    [-2.1, -1],
    [-0.9, 0.9],
    [-0.2, -0.1],
    [0.5, 0.6],
    [2.1, -1],
  ]
  for (const [i, [x, y]] of ridge.slice(1).entries()) {
    const [fromX, fromY] = ridge[i]
    for (let t = 0; t < 1; t += 0.03) yield [fromX + (x - fromX) * t, fromY + (y - fromY) * t]
  }
  for (let a = 0; a < 6.28; a += 0.12) yield [1.5 + 0.36 * Math.cos(a), 1.1 + 0.36 * Math.sin(a)]
}

/**
 * A wall of snow. `tool` gets a function that presses a dot into it, at a
 * point in surface pixels. The oldest dots fill up again.
 */
export function SnowWall(props) {
  const three = useThree()
  const spot = new Matrix4()
  const layers = []
  let next = 0

  function press(x, y) {
    spot.setPosition(x, y, 0)
    for (const mesh of layers) {
      mesh.setMatrixAt(next % most, spot)
      mesh.count = Math.min(most, next + 1)
      mesh.instanceMatrix.needsUpdate = true
    }
    next++
  }
  props.tool((x, y) => {
    const { width, height } = three.size()
    const view = three.viewport()
    press((x / width - 0.5) * view.width, (0.5 - y / height) * view.height)
  })
  createEffect(
    () => props.round,
    (round) => {
      next = 0
      for (const mesh of layers) mesh.count = 0
      if (round === 0) for (const [x, y] of sketch()) press(x, y)
      three.invalidate()
    },
  )

  const layer = (size, color, depth) => (
    <T
      is={InstancedMesh}
      args={[undefined, undefined, most]}
      ref={(node) => {
        layers.push(node.object)
        node.object.count = 0
      }}
      frustumCulled={false}
      position={[0, 0, depth]}
      raycast={() => {}}
    >
      <T is={CircleGeometry} args={[size, 20]} />
      <meshBasicMaterial color={color} />
    </T>
  )

  return (
    <>
      <mesh position={[0, 0, -0.1]} onPointerMove={props.onPointerMove}>
        <planeGeometry args={[60, 40]} />
        <meshBasicMaterial color="#e8f1f6" />
      </mesh>
      {layer(0.17, "#b9d3e4", 0.1)}
      {layer(0.12, "#2387bc", 0.2)}
    </>
  )
}
