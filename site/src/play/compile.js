// oxlint-disable-next-line import/no-unassigned-import -- it has to run before Babel loads.
import "./process.js"
import { transformSync } from "@babel/core"
import syntaxJsx from "@babel/plugin-syntax-jsx"
import commonjs from "@babel/plugin-transform-modules-commonjs"
import solid from "@solidjs/babel-plugin"

// Compiles an example in the browser, the way @solid-tiga/vite does on your
// machine. That plugin uses Solid's native compiler. Its browser build needs
// threads, and those need special headers from the server, so this is Solid's
// Babel plugin, which gives the same code.

/**
 * `args={[size(), 1]}` on a scene tag becomes a function, so that a change
 * builds the object again: what live-args.ts in @solid-tiga/vite does.
 */
function liveArgs({ types: t }, { domTags }) {
  const still = (node) =>
    !node ||
    t.isLiteral(node) ||
    t.isIdentifier(node) ||
    t.isFunction(node) ||
    (t.isUnaryExpression(node) && still(node.argument)) ||
    (t.isArrayExpression(node) && node.elements.every(still))
  return {
    visitor: {
      JSXOpeningElement({ node }) {
        const tag = node.name.name
        if (!t.isJSXIdentifier(node.name) || !/^[a-z]/.test(tag) || domTags.has(tag)) return
        if (node.attributes.some((attribute) => t.isJSXSpreadAttribute(attribute))) return
        const args = node.attributes.find((attribute) => attribute.name.name === "args")
        const value = args?.value?.expression
        if (!value || t.isJSXEmptyExpression(value) || still(value)) return
        args.value.expression = t.arrowFunctionExpression([], value)
      },
    },
  }
}

// Solid's compiler asks the scene's renderer for this one, and only the page has it.
const pageHelpers = /^import \{ (setProperty) as ([\w$]+) \} from "solid-tiga";?$/gm

const run = (from, ...plugins) =>
  transformSync(from, {
    babelrc: false,
    configFile: false,
    highlightCode: false,
    plugins,
  }).code

/**
 * Compiles one file to a CommonJS body. `options` are tigaSolidOptions() of
 * @solid-tiga/vite. Throws an error with `line` and `column`, both from 1.
 */
export function compile(code, options, shaders) {
  const domTags = new Set(options.renderers[0].elements)
  try {
    const own = [syntaxJsx, [liveArgs, { domTags }]]
    if (shaders) own.unshift(shaders)
    const plain = run(code, ...own)
    let solved
    try {
      solved = run(plain, [solid, options])
    } catch (error) {
      // `plain` has other line numbers. Ask again about the reader's own.
      run(code, [solid, options])
      throw error
    }
    solved = solved.replaceAll(pageHelpers, 'import { $1 as $2 } from "@solidjs/web";')
    return run(solved, [commonjs, { importInterop: "none", strictMode: true }])
  } catch (error) {
    // "unknown: Unexpected token (3:4)", and then a picture of the code.
    const message = error.message
      .split("\n")[0]
      .replace(/^\w*: /, "")
      .replace(/ \(\d+:\d+\)$/, "")
    const { line = 1, column = 0 } = error.loc ?? {}
    throw Object.assign(new Error(message), { line, column: column + 1 })
  }
}

/** Compiles all files: `{ path: code }` in, `{ path: body }` out. Errors name their `path`. */
export async function compileAll(files, options) {
  const usesShaders = Object.values(files).some((code) => code.includes('"use gpu"'))
  const shaders = usesShaders && (await import("unplugin-typegpu/babel")).default
  return Object.fromEntries(
    Object.entries(files).map(([path, code]) => {
      try {
        return [path, compile(code, options, code.includes('"use gpu"') && shaders)]
      } catch (error) {
        throw Object.assign(error, { path })
      }
    }),
  )
}
