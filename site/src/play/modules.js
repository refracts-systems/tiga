import { imports } from "./imports.js"

/** `../a/b.js` seen from `x/y/z.js` is `x/a/b.js`. */
export function resolve(from, to) {
  const path = from.split("/").slice(0, -1)
  for (const part of to.split("/")) {
    if (part === "..") path.pop()
    else if (part !== ".") path.push(part)
  }
  return path.join("/")
}

/** Everything the compiled files `require`, other than each other. */
export function packagesOf(bodies) {
  const names = Object.values(bodies).flatMap((body) =>
    [...body.matchAll(/\brequire\("([^".][^"]*)"\)/g)].map(([, name]) => name),
  )
  return [...new Set(names)]
}

/** Runs compiled files. Returns a function that gives the exports of one. */
export async function load(bodies) {
  const packages = {}
  await Promise.all(
    packagesOf(bodies).map(async (name) => {
      if (!Object.hasOwn(imports, name)) {
        const known = Object.keys(imports).join(", ")
        throw new Error(`"${name}" is not available here. This editor has ${known}.`)
      }
      packages[name] = await imports[name]()
    }),
  )
  const done = {}
  function get(path) {
    if (done[path]) return done[path]
    if (!Object.hasOwn(bodies, path)) throw new Error(`There is no file ${path}`)
    const exports = (done[path] = {})
    const require = (name) => packages[name] ?? get(resolve(path, name))
    // The code is what the reader typed into the editor of this page.
    // oxlint-disable-next-line no-new-func -- running it is the point.
    new Function("require", "exports", `${bodies[path]}\n//# sourceURL=${path}`)(require, exports)
    return exports
  }
  return get
}
