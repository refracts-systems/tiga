/** One slab of the Tiga logo. */
export function Slab(props) {
  return (
    <mesh position={props.position} rotation={[0, -0.5, 0]} castShadow>
      <boxGeometry args={[1, 1.8, 0.5]} />
      <meshStandardMaterial color="#2387bc" />
    </mesh>
  )
}

/** The ground, just under the slab at its lowest. */
export function Snow() {
  return (
    <mesh position={[0, -2, -1]} receiveShadow>
      <boxGeometry args={[40, 0.2, 8]} />
      <meshStandardMaterial color="#ffffff" />
    </mesh>
  )
}
