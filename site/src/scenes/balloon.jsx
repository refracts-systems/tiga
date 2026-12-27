/** A balloon on a string. Its parent holds the end of the string. */
export function Balloon() {
  return (
    <>
      <mesh position={[0, 0.7, 0]}>
        <boxGeometry args={[0.02, 1.4, 0.02]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
      <mesh position={[0, 1.7, 0]} scale={[1, 1.15, 1]}>
        <sphereGeometry args={[0.4, 24, 16]} />
        <meshStandardMaterial color="#e08a3c" roughness={0.4} />
      </mesh>
    </>
  )
}
