// Baku camera study. Keep the live Landing camera and scene intact.
/* global C, ba, params */
const { camera, render } = C.scene
const width = render.resolution_x,
  height = render.resolution_y
const lens = camera.data.lens
const origin = [camera.location[0], camera.location[1], camera.location[2]]
const rotation = [camera.rotation_euler[0], camera.rotation_euler[1], camera.rotation_euler[2]]
const shoot = async (path, w, h, mm, x, y, z, at) => {
  if (!path) return
  render.resolution_x = w
  render.resolution_y = h
  camera.data.lens = mm
  camera.location = [x, -z, y]
  if (at) {
    const dx = at[0] - x,
      dy = z - at[2],
      dz = y - at[1]
    camera.rotation_euler = [Math.atan2(Math.hypot(dx, dy), dz), 0, -Math.atan2(dx, dy)]
  }
  await ba.render.frame({
    engine: "CYCLES",
    device: "CPU",
    samples: params.samples ?? 12,
    percentage: 100,
    path,
  })
}
try {
  await shoot(params.tree, 760, 1040, 68, 9.3, 1.98, 15.4)
  await shoot(params.detail, 1060, 700, 91, 8.92, 1.87, 9.24)
  const focus = [9.018, 1.844, 6.797]
  await shoot(params.top, 1060, 700, 53, 8.68, 2.49, 7.06, focus)
  await shoot(params.side, 1060, 700, 62, 8.72, 1.895, 7.65, focus)
} finally {
  render.resolution_x = width
  render.resolution_y = height
  camera.data.lens = lens
  camera.location = origin
  camera.rotation_euler = rotation
}
return [params.tree, params.detail, params.top, params.side].filter(Boolean)
