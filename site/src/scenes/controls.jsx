/** The strip of controls over a canvas. */
export function Panel(props) {
  return <div class="panel">{props.children}</div>
}

/** A labelled slider that shows its value. */
export function Slider(props) {
  return (
    <label>
      {props.label}
      <input
        type="range"
        min={props.min ?? 0}
        max={props.max ?? 1}
        step={props.step ?? 0.01}
        value={props.value}
        onInput={(event) => props.onInput(Number(event.currentTarget.value))}
      />
      <output>{props.value}</output>
    </label>
  )
}

/** A button. Give it `on` when it stays pressed. */
export function Button(props) {
  return (
    <button
      type="button"
      aria-pressed={props.on === undefined ? undefined : String(props.on)}
      onClick={() => props.onClick()}
    >
      {props.children}
    </button>
  )
}

/** One line of text, or lines with `lines`. */
export function Note(props) {
  return props.lines ? <pre>{props.children}</pre> : <p aria-live="off">{props.children}</p>
}
