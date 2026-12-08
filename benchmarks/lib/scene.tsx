import { For } from "solid-js"
import type { TigaElement } from "solid-tiga"

/** Grid positions for N unit boxes centered near the origin. */
export function gridPositions(n: number, spacing = 1.2): Array<[number, number, number]> {
  const side = Math.ceil(Math.sqrt(n))
  const out: Array<[number, number, number]> = []
  for (let i = 0; i < n; i++) {
    const x = (i % side) * spacing - ((side - 1) * spacing) / 2
    const y = Math.floor(i / side) * spacing - ((side - 1) * spacing) / 2
    out.push([x, y, 0])
  }
  return out
}

/** N meshes sharing one box geometry via JSX children (catalogue boxGeometry each — Dawn counts geometries). Prefer shared via primitive for instancing benches. */
export function BoxGrid(props: {
  n: number
  interactive?: boolean
  onClick?: () => void
}): TigaElement {
  const cells = () => gridPositions(props.n).map((position, id) => ({ id, position }))
  return (
    <For each={cells()}>
      {(cell) => (
        <mesh
          position={cell.position}
          {...(props.interactive
            ? {
                onClick: props.onClick,
                onPointerMove: () => {},
              }
            : {})}
        >
          <boxGeometry args={[1, 1, 1]} />
          <meshBasicMaterial color="#56ccf2" />
        </mesh>
      )}
    </For>
  ) as unknown as TigaElement
}
