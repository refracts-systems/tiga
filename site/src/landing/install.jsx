// The install line on the landing page: colored by part, with a copy button.
import { createSignal } from "solid-js"

const COMMAND = "npm install solid-tiga @solid-tiga/web three"

/** The command split into colored parts: tool, verb, package names. */
const parts = [
  ["tool", "npm"],
  ["verb", " install "],
  ["pkg", "solid-tiga"],
  ["pkg", " @solid-tiga/web"],
  ["pkg", " three"],
]

export function Install() {
  const [label, setLabel] = createSignal("Copy")
  let code
  let timer

  async function copy() {
    clearTimeout(timer)
    try {
      await navigator.clipboard.writeText(COMMAND)
      setLabel("Copied")
    } catch {
      // No clipboard access (an insecure origin, or the user said no): select
      // the text so Ctrl+C copies it.
      getSelection()?.selectAllChildren(code)
      setLabel("Ctrl+C")
    }
    timer = setTimeout(() => setLabel("Copy"), 1600)
  }

  return (
    <div class="install block">
      <span class="prompt" aria-hidden="true">
        $
      </span>
      <code ref={(node) => (code = node)}>
        {parts.map(([kind, text]) => (
          <span class={kind}>{text}</span>
        ))}
      </code>
      <button class="copy" type="button" onClick={copy} aria-label="Copy the install command">
        {label()}
      </button>
    </div>
  )
}
