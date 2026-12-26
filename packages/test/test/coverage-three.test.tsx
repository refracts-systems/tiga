import { T } from "solid-tiga"
import * as THREE from "three/webgpu"
import { RectAreaLightTexturesLib } from "three/addons/lights/RectAreaLightTexturesLib.js"
import { color } from "three/tsl"
import { describe, expect, it } from "vitest"
import { Any, ball, dots, draw, expectDrawn, pick, slow, type Props } from "./draws.tsx"

// Every kind of three class an app is likely to use, drawn through Tiga. A new
// three that breaks one fails here. See draws.tsx for what "drawn" means.

const { DoubleSide } = THREE

describe("materials", () => {
  it.each([
    "MeshBasicMaterial",
    "MeshBasicNodeMaterial",
    "MeshLambertMaterial",
    "MeshLambertNodeMaterial",
    "MeshMatcapMaterial",
    "MeshMatcapNodeMaterial",
    "MeshNormalMaterial",
    "MeshNormalNodeMaterial",
    "MeshPhongMaterial",
    "MeshPhongNodeMaterial",
    "MeshPhysicalMaterial",
    "MeshPhysicalNodeMaterial",
    "MeshSSSNodeMaterial",
    "MeshStandardMaterial",
    "MeshStandardNodeMaterial",
    "MeshToonMaterial",
    "MeshToonNodeMaterial",
  ])("%s", slow, async (name) => {
    await expectDrawn(ball(() => ({ side: DoubleSide }), pick(THREE, name)))
  })

  it("NodeMaterial", slow, async () => {
    await expectDrawn(ball(() => ({ colorNode: color("red") }), THREE.NodeMaterial))
  })

  // With no shadow and no volume to show, these two draw nothing here.
  it.each(["ShadowMaterial", "VolumeNodeMaterial"])("%s compiles", slow, async (name) => {
    expect((await draw(ball(() => ({}), pick(THREE, name)))).said).toEqual([])
  })

  // Limits of three's WebGPURenderer. If one goes, say so in the docs.
  it.each([
    ["ShaderMaterial", { fragmentShader: "void main() { gl_FragColor = vec4(1.0); }" }],
    ["MeshDepthMaterial", {}],
  ] satisfies [string, Props][])("%s is still refused by three", slow, async (name, props) => {
    const { said } = await draw(ball(() => props, pick(THREE, name)))
    expect(said.join()).toContain("is not compatible")
  })

  it("a texture map", slow, async () => {
    await expectDrawn(ball(() => ({ map: dots() }), THREE.MeshBasicMaterial))
  })
})

const lights = (name: string) => () => (
  <>
    <Any is={pick(THREE, name)} position={[0, 1, 3]} intensity={30} />
    <mesh>
      <sphereGeometry />
      <meshStandardMaterial />
    </mesh>
  </>
)

describe("lights", () => {
  it.each(["PointLight", "SpotLight", "HemisphereLight", "ProjectorLight", "IESSpotLight"])(
    "%s",
    slow,
    async (name) => {
      await expectDrawn(lights(name))
    },
  )

  it("RectAreaLight, once its tables are set", slow, async () => {
    THREE.RectAreaLightNode.setLTC(RectAreaLightTexturesLib.init())
    await expectDrawn(lights("RectAreaLight"))
  })

  it("shadow maps", slow, async () => {
    await expectDrawn(() => (
      <>
        <directionalLight position={[2, 3, 4]} castShadow />
        <mesh castShadow receiveShadow>
          <boxGeometry />
          <meshStandardMaterial />
        </mesh>
      </>
    ))
  })
})

describe("geometries", () => {
  it.each([
    "CapsuleGeometry",
    "CircleGeometry",
    "ConeGeometry",
    "CylinderGeometry",
    "DodecahedronGeometry",
    "ExtrudeGeometry",
    "IcosahedronGeometry",
    "LatheGeometry",
    "OctahedronGeometry",
    "RingGeometry",
    "ShapeGeometry",
    "TetrahedronGeometry",
    "TorusGeometry",
    "TorusKnotGeometry",
    "TubeGeometry",
  ])("%s", slow, async (name) => {
    await expectDrawn(() => (
      <mesh>
        <Any is={pick(THREE, name)} />
        <T is={THREE.MeshNormalMaterial} side={DoubleSide} />
      </mesh>
    ))
  })
})

const red = () => <meshBasicMaterial color="red" />

const at = (x: number) => new THREE.Matrix4().makeTranslation(x, 0, 0)

describe("objects", () => {
  it("InstancedMesh", slow, async () => {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshNormalMaterial(), 2)
    mesh.setMatrixAt(0, at(-1))
    mesh.setMatrixAt(1, at(1))
    await expectDrawn(() => <primitive object={mesh} />)
  })

  it("BatchedMesh", slow, async () => {
    const mesh = new THREE.BatchedMesh(2, 100, 200, new THREE.MeshNormalMaterial())
    const box = mesh.addGeometry(new THREE.BoxGeometry())
    mesh.setMatrixAt(mesh.addInstance(box), at(-1))
    mesh.setMatrixAt(mesh.addInstance(box), at(1))
    await expectDrawn(() => <primitive object={mesh} />)
  })

  it("SkinnedMesh", slow, async () => {
    const box = new THREE.BoxGeometry()
    const count = box.getAttribute("position").count
    const weights = Float32Array.from({ length: count * 4 }, (_, i) => (i % 4 === 0 ? 1 : 0))
    box.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4))
    box.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4))
    const bone = new THREE.Bone()
    const mesh = new THREE.SkinnedMesh(box, new THREE.MeshNormalMaterial())
    mesh.add(bone)
    mesh.bind(new THREE.Skeleton([bone]))
    await expectDrawn(() => <primitive object={mesh} />)
  })

  it("morph targets", slow, async () => {
    const box = new THREE.BoxGeometry()
    box.morphAttributes.position = [new THREE.SphereGeometry(1, 3, 5).getAttribute("position")]
    const mesh = new THREE.Mesh(box, new THREE.MeshNormalMaterial())
    mesh.morphTargetInfluences = [0.5]
    await expectDrawn(() => <primitive object={mesh} />)
  })

  it("LOD", slow, async () => {
    const lod = new THREE.LOD()
    lod.addLevel(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshNormalMaterial()), 0)
    await expectDrawn(() => <primitive object={lod} />)
  })

  it("Points", slow, async () => {
    await expectDrawn(() => (
      <T is={THREE.Points}>
        <sphereGeometry />
        <T is={THREE.PointsMaterial} color="red" />
      </T>
    ))
  })

  it("Line", slow, async () => {
    await expectDrawn(() => (
      <T is={THREE.Line}>
        <T is={THREE.TorusGeometry} />
        <T is={THREE.LineBasicMaterial} color="red" />
      </T>
    ))
  })

  it("Sprite", slow, async () => {
    await expectDrawn(() => (
      <T is={THREE.Sprite}>
        <T is={THREE.SpriteMaterial} color="red" />
      </T>
    ))
  })

  it("ClippingGroup", slow, async () => {
    const planes = [new THREE.Plane(new THREE.Vector3(1, 0, 0), 0)]
    await expectDrawn(() => (
      <T is={THREE.ClippingGroup} clippingPlanes={planes}>
        <mesh>
          <boxGeometry />
          {red()}
        </mesh>
      </T>
    ))
  })

  it("BundleGroup", slow, async () => {
    await expectDrawn(() => (
      <T is={THREE.BundleGroup}>
        <mesh>
          <boxGeometry />
          {red()}
        </mesh>
      </T>
    ))
  })

  it.each(["AxesHelper", "GridHelper", "PolarGridHelper"])("%s", slow, async (name) => {
    await expectDrawn(() => <Any is={pick(THREE, name)} rotation={[1, 0, 0]} />)
  })
})
