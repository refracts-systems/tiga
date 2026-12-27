import { hasWebGPU } from "../surface.mjs"
import { draw } from "../stage/draw.jsx"
import { load } from "./modules.js"

// The page inside the editor. It draws what the editor sends, and says how that went.

const view = document.querySelector(".view")
const tell = (type, value) => parent.postMessage({ from: "tiga-play", type, value }, origin)
let current
let turn = 0

async function run({ bodies, app, scene, needsGpu }) {
  const mine = ++turn
  current?.stop()
  current = undefined
  document.body.style.cursor = ""
  try {
    if (needsGpu && !(await hasWebGPU())) {
      throw new Error("This one needs WebGPU, which this browser does not offer.")
    }
    const get = await load(bodies)
    const App = get(app).default
    const Scene = scene && get(scene).default
    if (typeof App !== "function") throw new Error(`${app} has no \`export default\` component`)
    if (mine !== turn) return
    const live = (type) => (value) => mine === turn && tell(type, value)
    const next = await draw(view, App, Scene, {
      backend: live("backend"),
      fail: live("fail"),
      frame: () => {
        view.classList.add("drawn")
        live("frame")()
      },
    })
    if (mine === turn) current = next
    else next.stop()
  } catch (error) {
    if (mine === turn) tell("fail", String(error?.message ?? error))
  }
}

addEventListener("message", ({ data, source, origin: from }) => {
  if (source === parent && from === origin && data?.to === "tiga-play") void run(data)
})
addEventListener("error", ({ message }) => tell("fail", message))
addEventListener("unhandledrejection", ({ reason }) =>
  tell("fail", String(reason?.message ?? reason)),
)
tell("ready")
