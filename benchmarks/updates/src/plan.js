// The order of the run: every library on a fresh page, starting with another one each pass.
export const PASSES = 3
export const COUNTS = [1000, 3000]
export const SHAPES = ["local", "lifted", "uniform"]
export const LIBS = [
  { id: "plain", page: "plain", label: "three.js, by hand" },
  { id: "tiga", page: "tiga", label: "Tiga" },
  { id: "threlte", page: "threlte", label: "Threlte" },
  { id: "tres", page: "tres", label: "TresJS" },
  { id: "r3f", page: "r3f", label: "R3F (memo)" },
  { id: "r3f-nomemo", page: "r3f", label: "R3F, no memo", shapes: ["lifted"] },
]

const KEY = "tiga-updates"

export const steps = []
for (let pass = 0; pass < PASSES; pass++) {
  for (const n of COUNTS) {
    for (const shape of SHAPES) {
      const libs = LIBS.filter(({ shapes }) => !shapes || shapes.includes(shape))
      for (let i = 0; i < libs.length; i++) {
        const { id, page } = libs[(i + pass) % libs.length]
        steps.push({ pass, n, shape, id, page })
      }
    }
  }
}

export const load = () => JSON.parse(sessionStorage.getItem(KEY) ?? "[]")
export const save = (rows) => sessionStorage.setItem(KEY, JSON.stringify(rows))
export const clear = () => sessionStorage.removeItem(KEY)
/** `root` leads from this page to the folder of index.html. */
export const go = (step, root) => {
  const next = steps[step]
  location.assign(next ? `${root}${next.page}/${next.page}.html?step=${step}` : `${root}index.html`)
}
