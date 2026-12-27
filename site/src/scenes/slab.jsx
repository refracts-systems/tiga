/** One slab of the Tiga logo. */
export function Slab(props) {
  return (
    <mesh position={props.position} rotation={[0, -0.5, 0]}>
      <boxGeometry args={[1, 1.8, 0.5]} />
      <meshStandardMaterial color="#2387bc" />
    </mesh>
  )
}
