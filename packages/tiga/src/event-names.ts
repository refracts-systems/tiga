// The event props Tiga handles itself. Only these names: Object3D has real
// callbacks such as onBeforeRender, which are assigned like any prop.

export const eventNames = [
  "onClick",
  "onPointerDown",
  "onPointerUp",
  "onPointerMove",
  "onPointerOver",
  "onPointerOut",
  "onPointerEnter",
  "onPointerLeave",
  "onPointerMissed",
  "onPointerCancel",
  "onDoubleClick",
  "onContextMenu",
  "onWheel",
  "onLostPointerCapture",
] as const

export type EventName = (typeof eventNames)[number]

// oxlint-disable-next-line typescript/no-explicit-any
export type EventHandler = (event: any) => void

const names: ReadonlySet<string> = new Set(eventNames)

export function isEventName(name: string): name is EventName {
  return names.has(name)
}
