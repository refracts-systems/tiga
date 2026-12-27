// Coordinates on the plane 21 metres in front of the camera. The poster
// includes overscan so the still and live image can use the very same crop.
export const desktop = {
  width: 64,
  height: 30,
  minWidth: 23,
  minHeight: 17.6,
  anchorX: 0.714,
  anchorY: 0.5,
  referenceWidth: 28.8,
  referenceHeight: 17.6,
  targetX: 7,
  scrollScale: 1,
}
export const portrait = {
  width: 34,
  height: 40,
  minWidth: 12.9,
  minHeight: 30,
  anchorX: 0.5,
  anchorY: 0.672,
  referenceWidth: 12.9,
  referenceHeight: 30,
  targetX: 5.4,
  scrollScale: 0.52,
}

// The sky without its stars and aurora. The page paints it as a CSS gradient
// before any script runs, and the sky canvas starts from the same colours.
export function skyStops(portraitMode) {
  const base = portraitMode ? 0.49 : 0.28
  return [
    [0, "#020b1e"],
    [base * 0.66, "#071932"],
    [base + 0.04, "#143661"],
    [base + 0.21, "#74a7be"],
    [1, "#243255"],
  ]
}

export function skyStyle(portraitMode) {
  const stops = skyStops(portraitMode).map(([at, hex]) => `${hex} ${(at * 100).toFixed(2)}%`)
  return `linear-gradient(${stops.join(", ")})`
}

export function posterStyle(frame) {
  const { width, height, minWidth, minHeight, anchorX, anchorY } = frame
  const fill = `max(100cqw / ${width}, 100cqh / ${height})`
  const fit = `min(100cqw / ${minWidth}, 100cqh / ${minHeight})`
  return `${(anchorX * 100).toFixed(1)}% ${(anchorY * 100).toFixed(1)}% / calc(${width} * max(${fill}, ${fit})) auto`
}

export function frameCamera(camera, frame, x, y, scroll, overscan = false) {
  const { aspect } = camera
  const { width, height, minWidth, minHeight, anchorX, anchorY } = frame
  const field = overscan
    ? height
    : Math.min(height, width / aspect, Math.max(minHeight, minWidth / aspect))
  const shiftX = (anchorX - 0.5) * frame.referenceWidth
  const shiftY = (anchorY - 0.5) * frame.referenceHeight
  const base = frame.targetX - shiftX
  const push = scroll * frame.scrollScale
  // Keep the optical centre fixed across breakpoints within one layout.
  // The near trees travel farther than the cabin during the lateral move.
  camera.position.set(base + x * 0.26, 4.32 + y * 0.125 + push * 0.34, 21 - push * 0.48)
  camera.lookAt(base + x * 0.068, 4.32 + shiftY + y * 0.035 + push * 0.085, 0)
  camera.fov = (Math.atan(field / 42) * 360) / Math.PI
  const w = field * aspect
  camera.setViewOffset(
    w,
    field,
    shiftX - (anchorX - 0.5) * w,
    shiftY - (anchorY - 0.5) * field,
    w,
    field,
  )
  camera.updateMatrixWorld()
}

// Exact step of a critically damped spring. It eases into a move from
// rest and carries velocity through a change of direction without ringing.
export function damp(axis, target, dt, rate) {
  const gap = axis.value - target
  const impulse = axis.velocity + rate * gap
  const decay = Math.exp(-rate * dt)
  axis.value = target + (gap + impulse * dt) * decay
  axis.velocity = (axis.velocity - rate * impulse * dt) * decay
  if (Math.abs(axis.value - target) < 0.0005 && Math.abs(axis.velocity) < 0.003) {
    axis.value = target
    axis.velocity = 0
  }
  return axis.value
}

// Software rasterization can take seconds per draw. Avoid paying for
// three more draws before the frame-time safeguard can detect it.
export function softwareRendering(backend) {
  if (backend.device?.adapterInfo?.isFallbackAdapter) return true
  const gl = backend.gl
  if (!gl) return false
  const info = gl.getExtension("WEBGL_debug_renderer_info")
  const name = gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)
  return /SwiftShader|llvmpipe|softpipe|software rasterizer|Microsoft Basic Render Driver/i.test(
    name,
  )
}

// Under sustained load move the last full-resolution frame in the compositor.
// The small crop keeps the edges covered as the frame shifts in either axis.
export function cachedView(dx, dy, scroll, portraitMode) {
  const x = -dx * (portraitMode ? 0.002 : 0.003)
  const y = dy * 0.0025 + scroll * (portraitMode ? 0.003 : 0.006)
  const scale =
    1 + Math.max(2 * Math.abs(x), 2 * Math.abs(y), scroll * (portraitMode ? 0.012 : 0.024))
  return { x, y, scale }
}
