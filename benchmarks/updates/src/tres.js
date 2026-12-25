import { createApp, nextTick } from "vue"
import { bench, start } from "./harness.js"
import App from "./tres/App.vue"

void bench(({ n, shape, app }) => {
  const setters = []
  const local = shape !== "lifted"
  const root = createApp(App, { first: start(n), shape, setters }).mount(app)
  if (local) {
    return {
      one: (i, x) => {
        setters[i](x)
        return nextTick()
      },
      all: (x) => {
        for (const set of setters) set(x)
        return nextTick()
      },
    }
  }
  return {
    one: (i, x) => {
      root.items[i].x = x
      return nextTick()
    },
    all: (x) => {
      for (const item of root.items) item.x = x
      return nextTick()
    },
  }
})
