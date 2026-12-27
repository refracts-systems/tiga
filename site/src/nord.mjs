// Nord (nordtheme.com) moved to the blue hour of the winter scene. Every role
// keeps its Nord hue. The background is the night sky, comments are lifted to
// moonlit rock so they stay readable, and yellow is the light in the windows.
export const blueHour = {
  "#2e3440": "#0e1f35", // Polar night: the editor
  "#616e88": "#8a9fba", // comments
  "#d8dee9": "#dbe5f1", // Snow storm: text
  "#eceff4": "#c3d2e4", // punctuation
  "#8fbcbb": "#8fcfc8", // Frost: types and attributes
  "#88c0d0": "#8fd2e8", // functions
  "#81a1c1": "#86b1de", // keywords and tags
  "#5e81ac": "#7fa5d8", // directives
  "#a3be8c": "#a8d3a0", // Aurora: strings
  "#b48ead": "#c8a8cf", // numbers
  "#ebcb8b": "#f2cf8d", // escapes
  "#d08770": "#e69d7b", // decorators
  "#bf616a": "#e58a92", // errors
}

// Shiki writes the editor's own two colours with an alpha channel.
const replacements = Object.fromEntries(
  Object.entries(blueHour).flatMap(([nord, ours]) => [
    [nord, ours],
    [nord + "ff", ours],
  ]),
)

/**
 * Recolours Shiki's Nord and wraps `mark`, a part of the code, in a <mark>.
 * `added` lines get a class, and with `shown` the other lines are left out:
 * after the highlighting, so an excerpt is coloured as in its file.
 */
export function nordTransformer(mark, { added = [], shown } = {}) {
  return {
    name: "tiga-blue-hour",
    preprocess(code, options) {
      options.colorReplacements = replacements
      options.mergeSameStyleTokens = true
      if (!mark) return
      const start = code.indexOf(mark)
      if (start < 0) throw new Error(`"${mark}" is not in the code`)
      options.decorations = [{ start, end: start + mark.length, tagName: "mark", properties: {} }]
    },
    line(node, line) {
      if (added.includes(line)) this.addClassToHast(node, "added")
    },
    code(node) {
      if (!shown) return
      const lines = node.children.filter((child) => child.type === "element")
      const kept = [...shown].toSorted((a, b) => a - b)
      node.children = kept.flatMap((line, i) => {
        const parts = [lines[line - 1], { type: "text", value: "\n" }]
        const gap = line > (kept[i - 1] ?? 0) + 1
        if (gap) this.addClassToHast(lines[line - 1], "after-gap")
        return parts
      })
    },
  }
}

/** The language of a file by its name, or of a lesson's snippet by its start. */
export function language(source) {
  if (/^(npm|npx|pnpm) /.test(source)) return "bash"
  if (/^[#.][\w-]+ \{/.test(source)) return "css"
  const extension = /^[\w./-]+\.(mjs|jsx|html)$/.exec(source)?.[1]
  return extension === "mjs" ? "js" : (extension ?? "jsx")
}
