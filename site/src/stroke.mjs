// The pointer stroke on the 0.2 to 0.3 page: eight moves in each of four frames.
export const samples = Array.from({ length: 33 }, (_, i) => [
  i,
  53 + 32 * Math.cos(i * 0.51) + 11 * Math.sin(i * 0.96),
])

export function stroke(mode) {
  const legacy = mode === "old"
  const points = mode === "last" ? samples.filter(([i]) => i % 8 === 0) : samples
  return { points, calls: legacy ? 32 : 4, kept: points.length - 1 }
}
