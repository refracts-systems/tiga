import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { execSync } from "node:child_process"

const root = fileURLToPath(new URL("../", import.meta.url))
const resultsDir = join(root, "results")

export interface BenchRow {
  name: string
  N: number
  frames: number
  msTotal: number
  msPerFrame: number
  geometries: number
  textures: number
  adapter: string
  extra?: string
}

function commitSha(): string {
  try {
    return execSync("git rev-parse --short HEAD", { cwd: root, encoding: "utf8" }).trim()
  } catch {
    return "unknown"
  }
}

function csvLine(row: BenchRow, commit: string): string {
  const cells = [
    row.name,
    String(row.N),
    String(row.frames),
    row.msTotal.toFixed(2),
    row.msPerFrame.toFixed(3),
    String(row.geometries),
    String(row.textures),
    row.adapter,
    commit,
    row.extra ?? "",
  ]
  return cells.map((c) => (c.includes(",") ? `"${c}"` : c)).join(",")
}

const csvHeader = "name,N,frames,ms_total,ms_per_frame,geometries,textures,adapter,commit,extra\n"

/** Truncate results/<file> to a header only. Call once at the start of a suite. */
export function resetCsv(file: string): void {
  mkdirSync(resultsDir, { recursive: true })
  writeFileSync(join(resultsDir, file), csvHeader)
}

/** Append one CSV row under results/<file>. Creates the file with a header if needed. */
export function appendCsv(file: string, row: BenchRow): void {
  mkdirSync(resultsDir, { recursive: true })
  const path = join(resultsDir, file)
  const line = csvLine(row, commitSha()) + "\n"
  if (!existsSync(path)) writeFileSync(path, csvHeader + line)
  else appendFileSync(path, line)
}

/** Ensure results dir exists (for SUMMARY.md writers). */
export function ensureResultsDir(): string {
  mkdirSync(resultsDir, { recursive: true })
  return resultsDir
}

export function resultsPath(...parts: string[]): string {
  return join(ensureResultsDir(), ...parts)
}
