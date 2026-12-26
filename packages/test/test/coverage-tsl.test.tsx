import { T, useFrame, useThree, type TigaElement, type TigaState } from "solid-tiga"
import { time, useCompute, useStorage, useUniform } from "solid-tiga/tsl"
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js"
import { bloom } from "three/addons/tsl/display/BloomNode.js"
import { dof } from "three/addons/tsl/display/DepthOfFieldNode.js"
import { fxaa } from "three/addons/tsl/display/FXAANode.js"
import { ao } from "three/addons/tsl/display/GTAONode.js"
import { traa } from "three/addons/tsl/display/TRAANode.js"
import * as TSL from "three/tsl"
import * as THREE from "three/webgpu"
import { describe, expect, it } from "vitest"
import { Any, ball, dots, expectDrawn, nothing, slow, type Class, type Props } from "./draws.tsx"

// The TSL functions and WebGPU features an app is likely to use, drawn through
// Tiga. A new three that breaks one fails here. Subgroups are missing:
// renderTest() asks for a device without optional features.

const { float, Fn, instanceIndex, positionLocal, screenUV, uint, uv, vec3, vec4 } = TSL
const red = vec3(1, 0, 0)
const noiseAt = positionLocal.mul(3)

const standard = THREE.MeshStandardNodeMaterial
const physical = THREE.MeshPhysicalNodeMaterial

describe("material slots", () => {
  const slots: Record<string, [props: () => Props, is?: Class]> = {
    colorNode: [() => ({ colorNode: red })],
    positionNode: [
      () => ({ colorNode: red, positionNode: positionLocal.add(TSL.normalLocal.mul(0.2)) }),
    ],
    "normalNode with normalMap": [
      () => ({ normalNode: TSL.normalMap(TSL.texture(dots())) }),
      standard,
    ],
    "normalNode with bumpMap": [
      () => ({ normalNode: TSL.bumpMap(TSL.mx_noise_float(noiseAt)) }),
      standard,
    ],
    "roughnessNode and metalnessNode": [
      () => ({ roughnessNode: float(0.3), metalnessNode: float(0.8) }),
      standard,
    ],
    emissiveNode: [() => ({ emissiveNode: vec3(0, 0, 1) }), standard],
    opacityNode: [() => ({ colorNode: red, transparent: true, opacityNode: float(0.5) })],
    fragmentNode: [() => ({ fragmentNode: vec4(1, 0, 0, 1) })],
    outputNode: [() => ({ outputNode: vec4(0, 1, 0, 1) })],
    vertexNode: [() => ({ colorNode: red, vertexNode: TSL.modelViewProjection })],
    "clearcoat, iridescence and sheen": [
      () => ({ clearcoat: 1, iridescence: 1, sheen: 1 }),
      physical,
    ],
    transmission: [() => ({ transmission: 1, thickness: 1 }), physical],
  }
  it.each(Object.entries(slots))("%s", slow, async (_, [props, is]) => {
    await expectDrawn(ball(props, is))
  })
})

const Ball = (): TigaElement => {
  const ink = useUniform(() => new THREE.Color("red"))
  return ball(() => ({ colorNode: ink }))()
}

describe("functions, as a colour", () => {
  const colours: Record<string, () => unknown> = {
    "Fn, If and Else": () =>
      Fn(() => {
        const result = vec3(0).toVar()
        TSL.If(uv().x.greaterThan(0.5), () => {
          result.assign(red)
        }).Else(() => {
          result.assign(vec3(0, 1, 0))
        })
        return result
      })(),
    Loop: () =>
      Fn(() => {
        const sum = float(0).toVar()
        TSL.Loop(4, () => {
          sum.addAssign(0.2)
        })
        return vec3(sum)
      })(),
    Discard: () =>
      Fn(() => {
        TSL.Discard(uv().x.greaterThan(0.5))
        return red
      })(),
    "select, mix and smoothstep": () =>
      TSL.mix(
        red,
        vec3(0, 0, 1),
        TSL.smoothstep(0, 1, TSL.select(uv().x.greaterThan(0.5), float(1), uv().y)),
      ),
    texture: () => TSL.texture(dots(), uv().mul(2)),
    triplanarTexture: () => TSL.triplanarTexture(TSL.texture(dots())),
    mx_noise_float: () => vec3(TSL.mx_noise_float(noiseAt)),
    mx_fractal_noise_float: () => vec3(TSL.mx_fractal_noise_float(noiseAt)),
    mx_worley_noise_float: () => vec3(TSL.mx_worley_noise_float(noiseAt)),
    "triNoise3D with Tiga's time": () => vec3(TSL.triNoise3D(positionLocal, float(1), time)),
    "oscSine with Tiga's time": () => vec3(TSL.oscSine(time)),
    hash: () => vec3(TSL.hash(TSL.vertexIndex)),
    varying: () => TSL.varying(positionLocal),
    attribute: () => TSL.attribute("normal", "vec3"),
    uniformArray: () =>
      TSL.uniformArray([new THREE.Color("red"), new THREE.Color("blue")]).element(1),
    wgslFn: () =>
      TSL.wgslFn("fn red(a: f32) -> vec3<f32> { return vec3<f32>(a, 0.0, 0.0); }")({ a: float(1) }),
    screenUV: () => vec3(screenUV, 0),
  }
  it.each(Object.entries(colours))("%s", slow, async (_, colorNode) => {
    await expectDrawn(ball(() => ({ colorNode: colorNode() })))
  })

  it("useUniform", slow, async () => {
    await expectDrawn(() => <Ball />)
  })
})

const behind = (colorNode: () => unknown) => () => (
  <>
    <mesh position={[0, 0, -1]}>
      <boxGeometry args={[4, 1, 1]} />
      <meshBasicMaterial color="red" />
    </mesh>
    {ball(() => ({ transparent: true, colorNode: colorNode() }))()}
  </>
)

describe("the screen and the scene", () => {
  it("viewportSharedTexture", slow, async () => {
    await expectDrawn(behind(() => TSL.viewportSharedTexture(screenUV).rgb))
  })
  it("viewportLinearDepth", slow, async () => {
    await expectDrawn(behind(() => vec3(TSL.viewportLinearDepth)))
  })

  it("reflector", slow, async () => {
    await expectDrawn(() => {
      const mirror = TSL.reflector()
      return (
        <>
          <mesh>
            <boxGeometry />
            <meshBasicMaterial color="red" />
          </mesh>
          <mesh position={[0, -1, 0]} rotation={[-1.4, 0, 0]}>
            <planeGeometry args={[6, 6]} />
            <Any is={THREE.MeshBasicNodeMaterial} colorNode={mirror} />
          </mesh>
          <primitive object={mirror.target} />
        </>
      )
    })
  })

  const scenes: Record<string, (three: TigaState) => Props> = {
    backgroundNode: () => ({ backgroundNode: vec3(screenUV, 0) }),
    fogNode: () => ({ fogNode: TSL.fog(vec3(1, 1, 1), TSL.rangeFogFactor(1, 8)) }),
    "environment from PMREMGenerator": (three) => {
      const generator = new THREE.PMREMGenerator(three.renderer as THREE.WebGPURenderer)
      return { environment: generator.fromScene(new RoomEnvironment(), 0.04).texture }
    },
  }
  it.each(Object.entries(scenes))("scene %s", slow, async (_, props) => {
    const Setup = (): TigaElement => {
      const three = useThree()
      Object.assign(three.scene, props(three))
      return nothing
    }
    await expectDrawn(() => (
      <>
        <Setup />
        {ball(() => ({ metalness: 1, roughness: 0.2 }), standard)()}
      </>
    ))
  })
})

const Sprites = (): TigaElement => {
  const places = useStorage(new Float32Array([-1, 0, 0, 0, 1, 0, 0, 0]), "vec4")
  return (
    <Any is={THREE.Sprite} count={2}>
      <Any
        is={THREE.SpriteNodeMaterial}
        positionNode={places.element(instanceIndex).xyz}
        colorNode={red}
      />
    </Any>
  )
}

describe("compute", () => {
  type Floats = THREE.StorageBufferNode<"float">
  // @types/three 0.187 lacks the elements of these two.
  type Shared = { element(index: unknown): THREE.Node<"float"> }
  type Structs = { element(index: unknown): { get(name: string): THREE.Node<"vec4"> } }
  /** Runs a kernel that writes `expected` to 64 floats, and reads the first back. */
  const expectComputed = async (build: (out: Floats) => THREE.ComputeNode, expected: number) => {
    let out: Floats | undefined
    const Kernel = (): TigaElement => {
      const buffer = (out = useStorage(64))
      useCompute(() => build(buffer))
      return ball(() => ({ colorNode: vec3(buffer.element(uint(0)), 0, 0) }))()
    }
    await expectDrawn(
      () => <Kernel />,
      async (t) => {
        const bytes = await t.renderer.getArrayBufferAsync(out!.value)
        expect(new Float32Array(bytes as ArrayBuffer)[0]).toBe(expected)
      },
    )
  }

  it("Fn().compute()", slow, async () => {
    await expectComputed(
      (out) =>
        Fn(() => {
          out.element(instanceIndex).assign(float(2))
        })().compute(64),
      2,
    )
  })

  it("workgroupArray and workgroupBarrier", slow, async () => {
    await expectComputed((out) => {
      const shared = TSL.workgroupArray("float", 64) as unknown as Shared
      return Fn(() => {
        shared.element(TSL.localId.x).assign(float(3))
        TSL.workgroupBarrier()
        out.element(instanceIndex).assign(shared.element(uint(0)))
      })().compute(64, [64])
    }, 3)
  })

  it("atomicAdd", slow, async () => {
    await expectComputed((out) => {
      const total = TSL.instancedArray(1, "uint").toAtomic()
      return Fn(() => {
        TSL.atomicStore(total.element(uint(0)), uint(0))
        TSL.atomicAdd(total.element(uint(0)), uint(4))
        out.element(instanceIndex).assign(float(TSL.atomicLoad(total.element(uint(0)))))
      })().compute(1)
    }, 4)
  })

  it("struct", slow, async () => {
    await expectComputed((out) => {
      const Particle = TSL.struct({ position: "vec4", velocity: "vec4" })
      const particles = TSL.instancedArray(64, Particle as unknown as "vec4") as unknown as Structs
      return Fn(() => {
        const velocity = particles.element(instanceIndex).get("velocity")
        velocity.assign(vec4(5))
        out.element(instanceIndex).assign(velocity.x)
      })().compute(64)
    }, 5)
  })

  it("textureStore to a StorageTexture", slow, async () => {
    const target = new THREE.StorageTexture(16, 16)
    const Painted = (): TigaElement => {
      useCompute(() =>
        Fn(() => {
          const at = TSL.uvec2(instanceIndex.mod(uint(16)), instanceIndex.div(uint(16)))
          TSL.textureStore(target, at, vec4(1, 0, 0, 1)).toWriteOnly()
        })().compute(256),
      )
      return ball(() => ({ colorNode: TSL.texture(target) }))()
    }
    await expectDrawn(() => <Painted />)
  })

  it("sprites placed by a storage buffer", slow, async () => {
    await expectDrawn(() => <Sprites />)
  })

  it("an indirect draw", slow, async () => {
    const box = new THREE.BoxGeometry()
    const [indices, instances] = [36, 1]
    box.setIndirect(
      new THREE.IndirectStorageBufferAttribute(new Uint32Array([indices, instances, 0, 0, 0]), 5),
    )
    await expectDrawn(() => (
      <mesh>
        <primitive object={box} attach="geometry" />
        <T is={THREE.MeshNormalMaterial} />
      </mesh>
    ))
  })
})

describe("post-processing, in the render phase", () => {
  type Pass = ReturnType<typeof TSL.pass>
  /** Also writes the normals and the velocity, which some effects read. */
  const more = (scene: Pass): Pass => {
    scene.setMRT(TSL.mrt({ output: TSL.output, normal: TSL.normalView, velocity: TSL.velocity }))
    return scene
  }
  const effects: Record<string, (scene: Pass, camera: THREE.Camera) => unknown> = {
    pass: (scene) => scene.getTextureNode().mul(0.5),
    mrt: (scene) => more(scene).getTextureNode("normal"),
    fxaa: (scene) => fxaa(scene.getTextureNode()),
    bloom: (scene) => scene.getTextureNode().add(bloom(scene.getTextureNode())),
    ao: (scene, camera) =>
      ao(
        more(scene).getTextureNode("depth"),
        scene.getTextureNode("normal"),
        camera,
      ).getTextureNode().r,
    dof: (scene) => dof(scene.getTextureNode(), scene.getViewZNode(), float(5), float(1), float(1)),
    traa: (scene, camera) =>
      traa(
        more(scene).getTextureNode(),
        scene.getTextureNode("depth"),
        scene.getTextureNode("velocity"),
        camera,
      ),
  }
  it.each(Object.entries(effects))("%s", slow, async (_, effect) => {
    const Post = (): TigaElement => {
      const three = useThree()
      let pipeline: THREE.RenderPipeline | undefined
      useFrame(
        () => {
          if (!pipeline) {
            pipeline = new THREE.RenderPipeline(three.renderer as THREE.WebGPURenderer)
            Object.assign(pipeline, {
              outputNode: effect(TSL.pass(three.scene, three.camera), three.camera),
            })
          }
          pipeline.render()
        },
        { phase: "render" },
      )
      return nothing
    }
    await expectDrawn(() => (
      <>
        {ball(() => ({}), standard)()}
        <Post />
      </>
    ))
  })
})
