// Demo 5: a planted error. <boxGeometri> is a typo. It compiles (the Vite
// plugin sends any non-DOM tag to Tiga), and Tiga throws TIGA_E001 when it
// builds the element. <Errored> keeps the failure inside this scene, and the
// panel prints the code, the message and the fix, which is all an agent needs
// to repair it.
import { createSignal, Errored } from "solid-js"

const [planted, setPlanted] = createSignal(true)
// The boundary's fallback stores the error accessor here and the DOM panel
// reads it in JSX. The fallback runs in an owned scope, hence ownedWrite; it
// stores the accessor without reading it, so nothing reads untracked.
const [caughtError, setCaughtError] = createSignal(null, { ownedWrite: true })
const caught = () => caughtError()?.()
let retry = () => {}

export const id = "error"
export const title = "Planted error"
export const summary =
  "A misspelt tag throws a coded TigaError. The boundary contains it, and the message names the tag, the fix and the docs section."

function Typo() {
  return (
    <mesh rotation={[0.4, 0.6, 0]}>
      <boxGeometri args={[1.5, 1.5, 1.5]} />
      <meshStandardMaterial color="#6fcf97" />
    </mesh>
  )
}

function Fixed() {
  return (
    <mesh rotation={[0.4, 0.6, 0]}>
      <boxGeometry args={[1.5, 1.5, 1.5]} />
      <meshStandardMaterial color="#6fcf97" />
    </mesh>
  )
}

function Broken() {
  return (
    <mesh rotation={[0.4, 0.6, 0]}>
      <boxGeometry args={[1.5, 1.5, 1.5]} />
      <meshBasicMaterial color="#eb5757" wireframe />
    </mesh>
  )
}

export function Scene() {
  return (
    <Errored
      fallback={(error, reset) => {
        retry = reset
        setCaughtError(() => error)
        return <Broken />
      }}
    >
      {planted() ? <Typo /> : <Fixed />}
    </Errored>
  )
}

const fix = () => {
  setPlanted(false)
  setCaughtError(null)
  retry()
}

const plant = () => {
  setPlanted(true)
  retry()
}

const docsUrl = (code) =>
  `https://github.com/refracts-systems/tiga/blob/main/docs/errors.md#${code.toLowerCase()}`

export function Panel() {
  return (
    <div class="controls">
      <div class="buttons">
        <button type="button" disabled={!planted()} onClick={fix}>
          Fix the typo
        </button>
        <button type="button" disabled={planted()} onClick={plant}>
          Plant it again
        </button>
      </div>
      {caught() ? (
        <div class="error-report" role="alert">
          <code data-testid="error-code">{caught().code ?? caught().name}</code>
          <p>{caught().message}</p>
          {caught().code ? (
            <a href={docsUrl(caught().code)} target="_blank" rel="noreferrer">
              docs/errors.md#{caught().code.toLowerCase()}
            </a>
          ) : null}
        </div>
      ) : (
        <p>No error. The box renders with boxGeometry.</p>
      )}
    </div>
  )
}
