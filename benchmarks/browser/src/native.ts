import { ROUNDS, SAMPLES, WARMUP, type WayName } from "../../native/run.ts"
import { CASES, HEIGHT, WIDTH, type GridCase } from "../../native/scene.tsx"
import { browserCase, type CaseResult } from "./native-case.ts"

const labels: Record<WayName, string> = { native: "WebGPU", three: "three.js", tiga: "Tiga" }
const caseName = ({ n, instanced }: GridCase): string =>
  `${n.toLocaleString("en")} ${instanced ? "instances, 1 draw" : "meshes"}`

const element = (id: string): HTMLElement => document.getElementById(id)!
const status = element("status")
const rows = element("rows") as HTMLTableSectionElement
const pictures = element("pictures")
const buttons: HTMLButtonElement[] = []
const finished: object[] = []

let hidden = false
document.addEventListener("visibilitychange", () => {
  if (document.hidden) hidden = true
})

function button(parent: HTMLElement, label: string, onClick: () => void): HTMLButtonElement {
  const node = document.createElement("button")
  node.textContent = label
  node.addEventListener("click", onClick)
  parent.append(node)
  return node
}

function show({ results, ...info }: CaseResult): void {
  const three = results.find(({ name }) => name === "three")!
  const row = rows.insertRow()
  row.insertCell().textContent = caseName(info)
  for (const { cpu } of results) {
    const ratio = cpu.p50 / three.cpu.p50
    row.insertCell().textContent = `${cpu.p50.toFixed(2)} ms (${ratio.toFixed(2)}×)`
  }
  row.insertCell().textContent = results.map(({ done }) => done.p50.toFixed(2)).join(" / ")

  pictures.replaceChildren(
    ...results.map(({ name, picture }) => {
      const figure = document.createElement("figure")
      const canvas = document.createElement("canvas")
      canvas.width = WIDTH
      canvas.height = HEIGHT
      const image = new ImageData(new Uint8ClampedArray(picture), WIDTH, HEIGHT)
      canvas.getContext("2d")!.putImageData(image, 0, 0)
      const caption = document.createElement("figcaption")
      caption.textContent = labels[name]
      figure.append(canvas, caption)
      return figure
    }),
  )
  finished.push({
    ...info,
    rounds: ROUNDS,
    warmup: WARMUP,
    samples: SAMPLES,
    userAgent: navigator.userAgent,
    ways: results.map(({ name, cpu, done }) => ({ name, cpu, done })),
  })
}

async function run(cases: readonly GridCase[]): Promise<void> {
  for (const node of buttons) node.disabled = true
  try {
    for (const each of cases) {
      hidden = document.hidden
      status.textContent = `${caseName(each)}: setting up…`
      const result = await browserCase(each, async (name, turn, turns) => {
        status.textContent = `${caseName(each)}: ${labels[name]}, turn ${turn + 1} of ${turns}`
        // Lets the page repaint before the main thread is busy again.
        await new Promise((resolve) => setTimeout(resolve, 50))
      })
      if (hidden) {
        throw new Error("The tab was hidden, which slows it down. Keep it in front and run again.")
      }
      show(result)
      status.textContent = `Done, on ${result.adapter}.`
    }
  } catch (error) {
    status.textContent = `Stopped: ${error instanceof Error ? error.message : String(error)}`
  } finally {
    for (const node of buttons) node.disabled = false
  }
}

const controls = element("controls")
buttons.push(button(controls, "Run all", () => void run(CASES)))
for (const each of CASES) buttons.push(button(controls, caseName(each), () => void run([each])))
const copy = button(controls, "Copy JSON", () => {
  void navigator.clipboard.writeText(JSON.stringify(finished, null, 2)).then(
    () => (copy.textContent = "Copied"),
    () => (copy.textContent = "Copy failed"),
  )
})
if (import.meta.env.DEV) {
  status.textContent = "This is a development build, so Tiga and Solid run slower. Use pnpm native."
}
