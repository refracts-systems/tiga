// Which atlas tile each block face uses. Kept apart from textures.ts so the
// mesher (and its tests) never load three/webgpu.

/** Tile slots in the atlas (a power of two, so every mip level keeps tiles apart). */
export const SLOTS = 16

export const TILE = {
  grassTop: 0,
  grassSide: 1,
  dirt: 2,
  stone: 3,
  sand: 4,
  woodSide: 5,
  woodTop: 6,
  leaves: 7,
  glass: 8,
  brick: 9,
  water: 10,
} as const

export type Face = "top" | "bottom" | "side"

/** The atlas tile for a block id and the face being drawn. */
export function tileFor(id: number, face: Face): number {
  switch (id) {
    case 1:
      return face === "top" ? TILE.grassTop : face === "bottom" ? TILE.dirt : TILE.grassSide
    case 2:
      return TILE.dirt
    case 3:
      return TILE.stone
    case 4:
      return TILE.sand
    case 5:
      return face === "side" ? TILE.woodSide : TILE.woodTop
    case 6:
      return TILE.leaves
    case 7:
      return TILE.glass
    case 8:
      return TILE.brick
    default:
      return TILE.water
  }
}
