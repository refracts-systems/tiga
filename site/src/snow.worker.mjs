import { snowAnimation, snowPainter } from "./snow.mjs"

let update
self.addEventListener("message", ({ data }) => {
  if (data.canvas) {
    update = snowAnimation(snowPainter(data.canvas), self)
  } else {
    update(data)
  }
})
