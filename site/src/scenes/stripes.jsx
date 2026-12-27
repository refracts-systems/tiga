/** A knitted pattern, drawn on a 2D canvas. */
export function stripes() {
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 256
  const context = canvas.getContext("2d")
  for (let row = 0; row < 8; row++) {
    context.fillStyle = row % 2 ? "#0d4f7c" : "#fafcff"
    context.fillRect(0, row * 32, 256, 32)
    context.fillStyle = row % 2 ? "#fafcff" : "#74bfe8"
    for (let x = 0; x < 256; x += 32) {
      context.beginPath()
      context.moveTo(x + 4, row * 32 + 24)
      context.lineTo(x + 16, row * 32 + 8)
      context.lineTo(x + 28, row * 32 + 24)
      context.fill()
    }
  }
  return canvas
}
