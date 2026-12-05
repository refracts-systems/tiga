// Everything that differs between a browser, a NativeScript app and a test run
// goes through this interface. Code in `solid-tiga` never touches the DOM or a
// native API itself; oxlint enforces that for packages/tiga/src.

/** A pointer event in surface coordinates, the same on every platform. */
export interface TigaPointerInput {
  /** "leave": the pointer left the surface, so nothing is hovered any more. */
  type: "down" | "move" | "up" | "cancel" | "leave"
  /** One id per mouse, pen or finger. */
  pointerId: number
  pointerType: "mouse" | "pen" | "touch"
  /** CSS pixels from the surface's top left corner. */
  x: number
  y: number
  /** Bit mask, as in DOM PointerEvent.buttons. */
  buttons: number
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
  /** Returns a function that stops listening. */
  onPointer(callback: (event: TigaPointerInput) => void): () => void
  /** Calls back once, on the platform's next frame. Returns a cancel function. */
  requestFrame(callback: (time: number) => void): () => void
  loadAsset(url: string): Promise<ArrayBuffer | ImageBitmap>
}
