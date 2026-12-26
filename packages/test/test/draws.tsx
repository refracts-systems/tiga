import { T, type TigaElement } from "solid-tiga"
import { DataTexture } from "three"
import { MeshBasicNodeMaterial } from "three/webgpu"
import { expect, onTestFinished, vi } from "vitest"
import { renderTest, type RenderTest } from "@solid-tiga/test"

// For the coverage tests: does three draw this through Tiga, with no complaint?
// They prove that a class or a TSL function works at all, not that the picture
// is right in detail.

export type Props = Record<string, unknown>
export type Class = new () => object
/** <T> for a class picked by name, which its types cannot follow. */
export const Any: (props: Props & { is: Class }) => TigaElement = T as unknown as (
  props: Props & { is: Class },
) => TigaElement

export const slow: { timeout: number } = { timeout: 60_000 }
export const nothing: TigaElement = null as unknown as TigaElement

/** A class three exports, by name. */
export function pick(from: object, name: string): Class {
  const found = (from as Record<string, Class | undefined>)[name]
  if (!found) throw new Error(`three no longer exports ${name}`)
  return found
}

/** Four pixels, four colours. */
export function dots(): DataTexture {
  const reds = [255, 0, 0, 255, 0, 255, 0, 255]
  const blues = [0, 0, 255, 255, 255, 255, 0, 255]
  const texture = new DataTexture(new Uint8Array([...reds, ...blues]), 2, 2)
  texture.needsUpdate = true
  return texture
}

/** A lit ball with a material: node materials take their slots as props. */
export const ball =
  (props: () => Props, is: Class = MeshBasicNodeMaterial) =>
  (): TigaElement => (
    <>
      <ambientLight />
      <directionalLight position={[1, 2, 3]} />
      <mesh>
        <sphereGeometry />
        <Any is={is} {...props()} />
      </mesh>
    </>
  )

/** What three logs while it draws `code` for a few frames, and the colours it drew. */
export async function draw(
  code: () => TigaElement,
  after?: (t: RenderTest) => Promise<void>,
): Promise<{ said: string[]; colours: number }> {
  const said: string[] = []
  const spies = (["error", "warn"] as const).map((kind) =>
    vi.spyOn(console, kind).mockImplementation((...args: unknown[]) => {
      said.push(args.map(String).join(" "))
    }),
  )
  onTestFinished(() => {
    for (const spy of spies) spy.mockRestore()
  })
  const t = await renderTest(code)
  try {
    await t.render()
    t.advance(3)
    await t.render()
    // The GPU reports an invalid shader or pipeline a moment later.
    const { device } = t.renderer.backend as unknown as { device: GPUDevice }
    await device.queue.onSubmittedWorkDone()
    const colours = new Set<string>()
    const n = 96
    for (let i = 0; i < n * n; i++) {
      colours.add(t.pixel(((i % n) + 0.5) / n, (Math.floor(i / n) + 0.5) / n).join())
    }
    await after?.(t)
    return { said, colours: colours.size }
  } finally {
    await t.dispose()
  }
}

/** Fails when three complains, or draws one flat colour. */
export async function expectDrawn(
  code: () => TigaElement,
  after?: (t: RenderTest) => Promise<void>,
): Promise<void> {
  const { said, colours } = await draw(code, after)
  expect(said).toEqual([])
  expect(colours).toBeGreaterThan(1)
}
