// Everything that differs between a browser, a NativeScript app and a test run
// goes through this interface. Code in `solid-tiga` never touches the DOM or a
// native API itself; oxlint enforces that for packages/tiga/src.

/**
 * The platform's own event behind an input: a DOM PointerEvent, MouseEvent or
 * WheelEvent on the web. Handlers reach it as `event.nativeEvent`.
 */
export interface TigaNativeEvent {
  readonly type: string
  /** On the web, a wheel listener is passive (as in R3F): this does nothing there. */
  preventDefault(): void
  stopPropagation(): void
}

/** A pointer event in surface coordinates, the same on every platform. */
export interface TigaPointerInput {
  /**
   * "leave": the pointer left the surface, so nothing is hovered any more.
   * "dblclick" and "contextmenu" come from the platform (the DOM events on
   * the web); Tiga makes "click" itself from a down and an up.
   */
  type: "down" | "move" | "up" | "cancel" | "leave" | "wheel" | "dblclick" | "contextmenu"
  /** One id per mouse, pen or finger. */
  pointerId: number
  pointerType: "mouse" | "pen" | "touch"
  /** CSS pixels from the surface's top left corner. */
  x: number
  y: number
  /** Bit mask, as in DOM PointerEvent.buttons. */
  buttons: number
  /** The button that changed, as in DOM MouseEvent.button: 0 main, 2 secondary. */
  button?: number
  /** Modifier keys held. */
  shiftKey?: boolean
  ctrlKey?: boolean
  altKey?: boolean
  metaKey?: boolean
  /** Wheel distance, for "wheel". */
  deltaX?: number
  deltaY?: number
  /** The platform's event, if it has one. */
  native?: TigaNativeEvent
}

export interface SurfaceSize {
  /** CSS pixels. */
  width: number
  height: number
  /** Device pixels per CSS pixel. */
  dpr: number
}

export interface Surface {
  context: GPUCanvasContext
  size(): SurfaceSize
}

export interface PlatformAdapter {
  /** Platform name, for error messages and devtools. */
  readonly name: string
  createSurface(host: unknown): Promise<Surface>
  /** Returns a function that stops listening. */
  onResize(callback: () => void): () => void
  /** Report every input; <Canvas> delivers moves once per frame. Returns a function that stops listening. */
  onPointer(callback: (event: TigaPointerInput) => void): () => void
  /**
   * Keep sending this pointer's input after it leaves the surface, until
   * releasePointer() or the pointer goes up. Optional: without it, capture
   * still works inside the surface.
   */
  capturePointer?(pointerId: number): void
  releasePointer?(pointerId: number): void
  /** Calls back once, on the platform's next frame. Returns a cancel function. */
  requestFrame(callback: (time: number) => void): () => void
  loadAsset(url: string): Promise<ArrayBuffer | ImageBitmap>
}
