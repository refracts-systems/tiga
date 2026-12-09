// Publishes the packages for a version tag. Run by .github/workflows/release.yml
// on a pushed tag such as v0.1.0-beta.2; locally with --dry-run to check.
//
//   node scripts/release.ts check v0.1.0-beta.2      the tag matches every package
//   node scripts/release.ts notes v0.1.0-beta.2      the CHANGELOG section, for the GitHub release
//   node scripts/release.ts publish v0.1.0-beta.2 [--dry-run]
//
// publish packs each package with pnpm (which turns workspace: and catalog:
// into real versions) and publishes the tarball with npm, so npm's trusted
// publishing (OIDC from GitHub Actions, with provenance) needs no token.
// A version already on npm is skipped, so a failed run can be re-run.
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

/** In publish order: the others depend on solid-tiga. */
const PACKAGES = ["packages/tiga", "packages/vite", "packages/web", "packages/test"]

interface Manifest {
  name: string
  version: string
  private?: boolean
}

const manifest = (dir: string): Manifest =>
  JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Manifest

/** Prereleases (0.1.0-beta.2) go to `next`; releases to `latest`. */
export function distTag(version: string): "next" | "latest" {
  return version.includes("-") ? "next" : "latest"
}

/** Throws unless the tag is v<version> and every package has that version. */
export function checkTag(tag: string, versions: Record<string, string>): string {
  if (!/^v\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(tag)) {
    throw new Error(`${tag} is not a version tag such as v0.1.0 or v0.1.0-beta.2`)
  }
  const version = tag.slice(1)
  const wrong = Object.entries(versions).filter(([, v]) => v !== version)
  if (wrong.length > 0) {
    const list = wrong.map(([name, v]) => `${name}@${v}`).join(", ")
    throw new Error(`tag ${tag} does not match ${list}: bump every package to ${version} first`)
  }
  return version
}

/** The CHANGELOG section for a version, without its heading. */
export function releaseNotes(changelog: string, version: string): string {
  const lines = changelog.split("\n")
  const start = lines.findIndex(
    (line) => line.startsWith(`## ${version} `) || line === `## ${version}`,
  )
  if (start === -1) throw new Error(`CHANGELOG.md has no "## ${version}" section`)
  const end = lines.findIndex((line, i) => i > start && line.startsWith("## "))
  return lines
    .slice(start + 1, end === -1 ? undefined : end)
    .join("\n")
    .trim()
}

function published(name: string, version: string): boolean {
  try {
    const out = execFileSync("npm", ["view", `${name}@${version}`, "version"], {
      encoding: "utf8",
      shell: process.platform === "win32",
      stdio: ["ignore", "pipe", "ignore"],
    })
    return out.trim() === version
  } catch {
    return false
  }
}

function run(command: string, args: string[], cwd?: string): string {
  return execFileSync(command, args, {
    cwd,
    encoding: "utf8",
    shell: process.platform === "win32",
    stdio: ["ignore", "pipe", "inherit"],
  })
}

function main(): void {
  const [mode, tag, flag] = process.argv.slice(2)
  if (!mode || !tag)
    throw new Error("usage: node scripts/release.ts check|notes|publish <tag> [--dry-run]")
  const packages = PACKAGES.map((dir) => ({ dir, ...manifest(dir) }))
  const version = checkTag(tag, Object.fromEntries(packages.map((p) => [p.name, p.version])))

  if (mode === "check") {
    console.log(`${tag}: ${packages.length} packages at ${version}, dist-tag ${distTag(version)}`)
    return
  }
  if (mode === "notes") {
    console.log(releaseNotes(readFileSync("CHANGELOG.md", "utf8"), version))
    return
  }
  if (mode !== "publish") throw new Error(`unknown mode ${mode}`)

  const dryRun = flag === "--dry-run"
  const out = mkdtempSync(join(tmpdir(), "tiga-release-"))
  for (const pkg of packages) {
    if (pkg.private) continue
    // A dry run packs and checks every package, published or not.
    if (!dryRun && published(pkg.name, version)) {
      console.log(`skip ${pkg.name}@${version}: already on npm`)
      continue
    }
    const before = new Set(readdirSync(out))
    run("pnpm", ["pack", "--pack-destination", out], pkg.dir)
    const tarball = readdirSync(out).find((file) => !before.has(file))
    if (!tarball) throw new Error(`pnpm pack wrote nothing for ${pkg.name}`)
    const args = ["publish", join(out, tarball), "--access", "public", "--tag", distTag(version)]
    if (dryRun) args.push("--dry-run")
    console.log(`npm ${args.join(" ")}`)
    run("npm", args)
  }
}

if (import.meta.main) main()
