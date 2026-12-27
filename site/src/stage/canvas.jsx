import { onCleanup } from "solid-js"
import { useThree } from "solid-tiga"
import { siteCanvas } from "../surface.mjs"

// The examples import Canvas from @solid-tiga/web, as a reader's app does. In
// this site that import resolves to this file (see astro.config.mjs): the same
// Canvas, behind the driver check in surface.mjs, that also reports its frames.

let Surface
let reports

/** Call before rendering an example: its Canvas reports to `next`. */
export async function connect(next) {
  Surface ??= await siteCanvas()
  reports = next
}

function Reporter(props) {
  const three = useThree()
  onCleanup(three.loop.trace(() => props.to.frame(three)))
  return null
}

export function Canvas(props) {
  const to = reports
  return (
    <Surface
      {...props}
      onCreated={(state) => {
        to.backend(state.backend)
        props.onCreated?.(state)
      }}
    >
      {props.children}
      <Reporter to={to} />
    </Surface>
  )
}
