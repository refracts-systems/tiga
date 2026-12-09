// Block colors. Flat colors, shaded by face direction in the mesher.
export const COLORS: Array<[number, number, number]> = [
  [0, 0, 0], // air
  [0.37, 0.72, 0.4], // grass
  [0.55, 0.38, 0.24], // dirt
  [0.5, 0.52, 0.56], // stone
  [0.86, 0.8, 0.55], // sand
  [0.55, 0.4, 0.22], // wood
  [0.25, 0.55, 0.27], // leaves
  [0.72, 0.86, 0.92], // glass
  [0.68, 0.3, 0.25], // brick
  [0.25, 0.45, 0.78], // water
]

/** The blocks a player can place, in hotbar order (keys 1–8). */
export const HOTBAR: number[] = [1, 2, 3, 4, 5, 6, 7, 8]
