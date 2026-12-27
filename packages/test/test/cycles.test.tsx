import { createMemo, createSignal, flush, Loading, Show } from "solid-js"
import { T, useFrame, useLoader, useThree, type TigaElement } from "solid-tiga"
import { useCompute, useStorage, useUniform } from "solid-tiga/tsl"
import * as THREE from "three/webgpu"
import { float, Fn, instanceIndex, uint, vec3 } from "three/tsl"
import { describe, expect, it } from "vitest"
import { renderTest } from "@solid-tiga/test"
import { Any } from "./draws.tsx"

const slow = { timeout: 60_000 }
const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

/** What GLTFLoader gives for a skinned model with a texture, without a file. */
class Models {
  async loadAsync(): Promise<{ scene: THREE.Group; scenes: THREE.Group[] }> {
    const geometry = new THREE.BoxGeometry()
    const count = geometry.attributes["position"]!.count * 4
    const weights = Float32Array.from({ length: count }, (_, i) => (i % 4 ? 0 : 1))
    geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Uint16Array(count), 4))
    geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4))
    const map = new THREE.DataTexture(new Uint8Array(64).fill(200), 4, 4)
    map.needsUpdate = true
    const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial({ map }))
    const bone = new THREE.Bone()
    mesh.add(bone)
    mesh.bind(new THREE.Skeleton([bone]))
    const scene = new THREE.Group().add(mesh)
    return { scene, scenes: [scene] }
  }
}

const scenes: Record<string, () => TigaElement> = {
  "a textured mesh with handlers and a useFrame": () => {
    useFrame(() => {})
    return (
      <mesh onClick={() => {}} onPointerMove={() => {}}>
        <boxGeometry />
        <meshStandardMaterial>
          <T
            is={THREE.DataTexture}
            attach="map"
            args={[new Uint8Array(64).fill(200), 4, 4]}
            needsUpdate
          />
        </meshStandardMaterial>
      </mesh>
    )
  },
  "a light with a shadow": () => (
    <>
      <directionalLight castShadow position={[1, 2, 3]} />
      <mesh castShadow receiveShadow>
        <boxGeometry />
        <meshStandardMaterial />
      </mesh>
    </>
  ),
  "a TSL material with a uniform": () => {
    const heat = useUniform(() => 0.5)
    return (
      <mesh>
        <boxGeometry />
        <Any is={THREE.MeshStandardNodeMaterial} colorNode={vec3(heat, 0, 0)} />
      </mesh>
    )
  },
  "a compute shader": () => {
    const buffer = useStorage(64)
    useCompute(() =>
      Fn(() => {
        buffer.element(instanceIndex).addAssign(float(1))
      })().compute(64),
    )
    return (
      <mesh>
        <boxGeometry />
        <Any is={THREE.MeshBasicNodeMaterial} colorNode={vec3(buffer.element(uint(0)), 0, 0)} />
      </mesh>
    )
  },
  "a skinned model from useLoader": () => {
    const model = useLoader(Models, "worm.glb")
    return (
      <Loading>
        <primitive object={model().scene} />
      </Loading>
    )
  },
}

describe("mounting and unmounting again and again", () => {
  it.each(Object.entries(scenes))("keeps no GPU memory of %s", slow, async (_, View) => {
    const [on, setOn] = createSignal(false)
    const t = await renderTest(() => (
      <>
        <ambientLight />
        <Show when={on()}>
          <View />
        </Show>
      </>
    ))
    t.renderer.shadowMap.enabled = true
    let most = 0
    const cycles = async (count: number): Promise<object> => {
      for (let i = 0; i < count; i++) {
        setOn(true)
        flush()
        await turn()
        flush()
        t.advance(1)
        most = Math.max(most, t.gpu().geometries)
        setOn(false)
        flush()
        await turn()
        t.advance(1)
      }
      return { ...t.renderer.info.memory }
    }
    // The first rounds make what the renderer keeps for itself.
    const early = await cycles(5)
    expect(await cycles(25)).toEqual(early)
    expect(most).toBeGreaterThan(0)
    await t.dispose()
  })
})

// docs/r3f-port.md, "Adding an object without a freeze".
it(
  "draws a late object without compiling in its frame, once compileAsync() has run",
  slow,
  async () => {
    const material = new THREE.MeshBasicNodeMaterial({ color: "red" })
    const [on, setOn] = createSignal<"cold" | "ready">()
    const Ready = (): TigaElement => {
      const three = useThree()
      const ready = createMemo(async () => {
        const stand = new THREE.Mesh(new THREE.SphereGeometry(), material)
        await three.renderer!.compileAsync(stand, three.camera, three.scene)
        stand.geometry.dispose()
        return true
      })
      return (
        <Loading>
          <Show when={ready()}>
            <mesh material={material}>
              <sphereGeometry />
            </mesh>
          </Show>
        </Loading>
      )
    }
    const t = await renderTest(() => (
      <Show when={on()} keyed>
        {(how) =>
          how === "ready" ? (
            <Ready />
          ) : (
            <mesh>
              <sphereGeometry />
              <meshBasicMaterial color="blue" />
            </mesh>
          )
        }
      </Show>
    ))
    const { device } = t.renderer.backend as unknown as { device: GPUDevice }
    let held = 0
    const create = device.createRenderPipeline.bind(device)
    device.createRenderPipeline = (options) => {
      held++
      return create(options)
    }
    const show = async (how: "cold" | "ready"): Promise<number> => {
      held = 0
      setOn(how)
      flush()
      for (let i = 0; i < 200 && t.scene.children.length === 0; i++) {
        await new Promise((resolve) => setTimeout(resolve, 10))
        flush()
      }
      await t.render()
      return held
    }
    expect(await show("cold")).toBe(1)
    setOn(undefined)
    flush()
    await turn()
    expect(await show("ready")).toBe(0)
    expect(t.pixel(0.5, 0.5)[0]).toBeGreaterThan(200)
    await t.dispose()
    material.dispose()
  },
)

// docs/r3f-port.md, the same section: a light that waits at intensity 0.
it("compiles nothing when a mounted shadow light goes from 0 to bright", slow, async () => {
  const [bright, setBright] = createSignal(0)
  const [extra, setExtra] = createSignal(false)
  const t = await renderTest(() => (
    <>
      <ambientLight intensity={0.1} />
      <directionalLight castShadow position={[0, 0, 5]} intensity={bright()} />
      <Show when={extra()}>
        <directionalLight castShadow position={[2, 0, 5]} />
      </Show>
      <mesh castShadow receiveShadow>
        <boxGeometry args={[2, 2, 1]} />
        <meshStandardMaterial />
      </mesh>
    </>
  ))
  t.renderer.shadowMap.enabled = true
  await t.render()
  const { device } = t.renderer.backend as unknown as { device: GPUDevice }
  let held = 0
  const create = device.createRenderPipeline.bind(device)
  device.createRenderPipeline = (options) => {
    held++
    return create(options)
  }
  const dark = t.pixel(0.5, 0.5)[0]
  setBright(3)
  flush()
  await t.render()
  expect(t.pixel(0.5, 0.5)[0]).toBeGreaterThan(dark + 50)
  expect(held).toBe(0)
  // A light that mounts now changes every lit material.
  setExtra(true)
  flush()
  await t.render()
  expect(held).toBeGreaterThan(0)
  await t.dispose()
})
