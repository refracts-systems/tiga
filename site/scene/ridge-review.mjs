// Baku camera inspection for the mountain pass. Retain the perspective and axis of Landing.
/* global C,D,ba,params */
const { camera, render } = C.scene
const { resolution_x: w, resolution_y: h } = render
const lens = camera.data.lens
const origin = [camera.location[0], camera.location[1], camera.location[2]]
const masked = ["Firs", "Chalet", "Firelight", "Snowfield", "Foothills"]
  .map((name) => D.objects.get(name))
  .filter((o) => o.visible_camera)
const capture = (path, samples) =>
  ba.render.frame({ engine: "CYCLES", device: "CPU", samples, percentage: 100, path })
if (params.wide) await capture(params.wide, params.samples ?? 6)
try {
  for (const ob of masked) ob.visible_camera = false
  render.resolution_x = 1350
  render.resolution_y = 540
  camera.location = [3.4, -21, 6.65]
  camera.data.lens = 54
  await capture(params.detail, 4)
} finally {
  for (const ob of masked) ob.visible_camera = true
  camera.location = origin
  camera.data.lens = lens
  render.resolution_x = w
  render.resolution_y = h
}
return [params.wide, params.detail]
