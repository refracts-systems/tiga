import { flushSync, mount } from "svelte"
import { bench, start } from "./harness.js"
import App from "./threlte/App.svelte"

void bench(({ n, shape, app }) => {
  const setters = []
  const { one, all } = mount(App, {
    target: app,
    props: { first: start(n), shape, setters },
  })
  if (shape !== "lifted") {
    return {
      one: (i, x) => {
        setters[i](x)
        flushSync()
      },
      all: (x) => {
        for (const set of setters) set(x)
        flushSync()
      },
    }
  }
  return {
    one: (i, x) => {
      one(i, x)
      flushSync()
    },
    all: (x) => {
      all(x)
      flushSync()
    },
  }
})
