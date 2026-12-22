import { rm } from "node:fs/promises"
import { build } from "vite"

// One production build per library: their JSX plugins would claim each other's files.
await rm("dist", { recursive: true, force: true })
for (const mode of ["home", "plain", "tiga", "r3f", "threlte", "tres"]) {
  await build({ mode, logLevel: "warn" })
}
