const columns = Array.from({ length: 12 }, (_, i) => i)
const rows = Array.from({ length: 5 }, (_, i) => i)

/** Sixty slabs. Each reads `lift` for its own place, turn and colour. */
export function Wall(props) {
  return rows.map((row) =>
    columns.map((column) => {
      const wave = Math.sin(column * 0.55 + row * 0.7)
      return (
        <mesh
          position={[(column - 5.5) * 0.62, (row - 2) * 0.8, wave * props.lift * 1.4]}
          rotation={[0, wave * props.lift * 1.2, 0]}
        >
          <boxGeometry args={[0.52, 0.7, 0.16]} />
          <meshStandardMaterial color={wave * props.lift > 0.35 ? "#74bfe8" : "#2387bc"} />
        </mesh>
      )
    }),
  )
}
