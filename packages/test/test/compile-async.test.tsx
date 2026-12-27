import { For } from "solid-js"
import { mx_fractal_noise_vec3, positionLocal } from "three/tsl"
import { MeshStandardNodeMaterial } from "three/webgpu"
import { expect, it } from "vitest"
import { renderTest } from "@solid-tiga/test"
import { Any } from "./draws.tsx"

// After 8 ms of work, three's compileAsync() waits for the next
// requestAnimationFrame, which Node does not have.
it("compiles a scene that takes longer than three's 8 ms", { timeout: 60_000 }, async () => {
  const sizes = Array.from({ length: 12 }, (_, i) => i + 1.5)
  const t = await renderTest(() => (
    <For each={sizes}>
      {(size) => (
        <mesh>
          <boxGeometry />
          <Any
            is={MeshStandardNodeMaterial}
            colorNode={mx_fractal_noise_vec3(positionLocal.mul(size))}
          />
        </mesh>
      )}
    </For>
  ))
  const start = performance.now()
  await t.renderer.compileAsync(t.scene, t.camera)
  expect(performance.now() - start).toBeGreaterThan(8)
  await t.dispose()
})
