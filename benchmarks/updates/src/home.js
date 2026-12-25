import { clear, COUNTS, go, LIBS, load, SHAPES, steps } from "./plan.js"

const element = (id) => document.getElementById(id)
const mid = (values) => values.toSorted((a, b) => a - b)[values.length >> 1]
const us = (value) => (value < 100 ? value.toFixed(2) : Math.round(value).toLocaleString("en"))

const shapes = {
  local: "State in each mesh's component",
  lifted: "State in one list in the parent",
  uniform: "State in each mesh's component, written to a shader uniform",
}

function table(n, shape, rows) {
  const node = document.createElement("table")
  const caption = node.createCaption()
  caption.textContent = `${shapes[shape]}, ${n.toLocaleString("en")} meshes`
  const head = node.createTHead().insertRow()
  for (const text of ["", "One mesh changes, µs", "All meshes change, µs"]) {
    const cell = document.createElement("th")
    cell.textContent = text
    head.append(cell)
  }
  const body = node.createTBody()
  for (const { id, label } of LIBS) {
    const own = rows.filter((row) => row.n === n && row.shape === shape && row.id === id)
    if (own.length === 0) continue
    const row = body.insertRow()
    row.insertCell().textContent = label
    for (const kind of ["one", "all"]) {
      const values = own.map((each) => each[kind].p50)
      row.insertCell().textContent = `${us(mid(values))}  (${us(Math.min(...values))}–${us(Math.max(...values))})`
    }
  }
  return node
}

const rows = load()
if (rows.length > 0) {
  element("status").textContent =
    rows.length === steps.length ? "Done." : `Incomplete: ${rows.length} of ${steps.length}.`
  for (const n of COUNTS)
    for (const shape of SHAPES) element("results").append(table(n, shape, rows))
}
element("start").addEventListener("click", () => {
  clear()
  go(0, "./")
})
element("copy").addEventListener("click", () => {
  void navigator.clipboard
    .writeText(JSON.stringify({ userAgent: navigator.userAgent, rows: load() }))
    .then(() => (element("copy").textContent = "Copied"))
})
