/** Soft daylight for a small example. */
export function Day() {
  return (
    <>
      <ambientLight intensity={1.5} />
      <directionalLight position={[-3, 6, 5]} intensity={2} />
    </>
  )
}
