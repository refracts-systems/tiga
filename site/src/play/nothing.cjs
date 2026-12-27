// Stands in for Node's `path` and `assert`, which Babel loads. In a browser it
// only asks for the name of the file, and there is none.
const last = (...parts) => parts.at(-1) ?? "/"
const assert = () => {}
module.exports = Object.assign(assert, {
  resolve: last,
  join: last,
  basename: last,
  dirname: () => "/",
  extname: () => "",
  relative: last,
  isAbsolute: () => true,
  sep: "/",
})
