// Baku Cycles pass for warm light on the ground. Hidden meshes still
// cast shadows. Restore the live perspective camera even on failure.
/* global C,D,ba,params */
const { camera, render } = C.scene
const { resolution_x: w, resolution_y: h } = render
const { type, ortho_scale: scale } = camera.data
const read = (v) => [v[0], v[1], v[2]]
const origin = read(camera.location),
  rotation = read(camera.rotation_euler)
const fill = D.materials.get("Drifts").node_tree.nodes.get("Sky fill").inputs[1]
const strength = fill.default_value
const hidden = ["Firs", "Foothills", "Chalet", "Firelight", "Summits"]
  .map((n) => D.objects.get(n))
  .filter((o) => o.visible_camera)
try {
  for (const o of hidden) o.visible_camera = false
  fill.default_value = 0
  camera.data.type = "ORTHO"
  camera.data.ortho_scale = 12
  camera.rotation_euler = [0, 0, 0]
  camera.location = [4, -5, 18]
  render.resolution_x = 512
  render.resolution_y = 512
  await ba.render.frame({
    path: params.path,
    engine: "CYCLES",
    device: "CPU",
    percentage: 100,
    samples: params.samples ?? 16,
  })
} finally {
  for (const o of hidden) o.visible_camera = true
  fill.default_value = strength
  camera.data.type = type
  camera.data.ortho_scale = scale
  camera.location = origin
  camera.rotation_euler = rotation
  render.resolution_x = w
  render.resolution_y = h
}
return params.path
