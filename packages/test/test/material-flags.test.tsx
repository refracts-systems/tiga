import { createSignal } from "solid-js"
import { applyProps, type TigaElement } from "solid-tiga"
import {
  AddOperation,
  AdditiveBlending,
  BackSide,
  DataTexture,
  DirectionalLight,
  DoubleSide,
  EquirectangularReflectionMapping,
  Float32BufferAttribute,
  Fog,
  FrontSide,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  MultiplyOperation,
  NormalBlending,
  ObjectSpaceNormalMap,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  PointsMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TangentSpaceNormalMap,
  type Material,
  type Object3D,
} from "three"
import { MeshPhongNodeMaterial } from "three/webgpu"
import { expect, it } from "vitest"
import { renderTest, type RenderTest } from "@solid-tiga/test"

// three bakes some material flags into the shader, and looks at them again
// only when the material's version changes. A prop that changes one after the
// first draw must look the same as a new material that had it from the start.

const size = 32

function texture(...rgba: number[]): DataTexture {
  const made = new DataTexture(new Uint8Array(rgba), 1, 1)
  made.needsUpdate = true
  return made
}

function sky(): DataTexture {
  const made = texture(255, 0, 0, 255)
  made.mapping = EquirectangularReflectionMapping
  return made
}

/** A ball with a color per vertex. */
function ball(): SphereGeometry {
  const geometry = new SphereGeometry(1.4, 9, 7)
  const count = geometry.getAttribute("position").count
  const colors = Array.from({ length: count }, (_, i) => [i / count, 0.2, 1 - i / count])
  geometry.setAttribute("color", new Float32BufferAttribute(colors.flat(), 3))
  return geometry
}

function pixels(t: RenderTest): number[] {
  const out: number[] = []
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) out.push(...t.pixel((x + 0.5) / size, (y + 0.5) / size))
  return out
}

/** Channels that differ by more than rounding. */
const different = (a: number[], b: number[]): number =>
  a.filter((value, i) => Math.abs(value - (b[i] ?? 0)) > 2).length

type Drawn = Object3D & { material: Material }
const onBall = (material: Material): Drawn => new Mesh(ball(), material)
/** A plane seen from behind. */
const onPlane = (material: Material): Drawn => {
  const mesh = new Mesh(new PlaneGeometry(2, 2), material)
  mesh.rotation.y = 2.6
  return mesh
}
const standard = (): Material => new MeshStandardMaterial({ color: "#88aaff" })
const faded = (): Material => new MeshStandardMaterial({ color: "#88aaff", opacity: 0.4 })

type Case = [
  prop: string,
  from: unknown,
  to: unknown,
  make: () => Material,
  draw?: (material: Material) => Drawn,
]

const cases: Case[] = [
  ["vertexColors", false, true, standard],
  ["vertexColors", true, false, standard],
  ["flatShading", false, true, standard],
  ["fog", true, false, standard],
  ["fog", false, true, standard],
  ["transparent", false, true, faded],
  ["transparent", true, false, faded],
  ["alphaHash", false, true, faded],
  ["alphaToCoverage", false, true, faded],
  ["premultipliedAlpha", false, true, () => Object.assign(faded(), { transparent: true })],
  ["blending", NormalBlending, AdditiveBlending, faded],
  ["side", FrontSide, BackSide, standard],
  ["side", BackSide, DoubleSide, standard],
  ["side", FrontSide, DoubleSide, standard, onPlane],
  [
    "combine",
    MultiplyOperation,
    AddOperation,
    () => new MeshBasicMaterial({ color: "#336699", envMap: sky(), reflectivity: 0.5 }),
  ],
  [
    "normalMapType",
    TangentSpaceNormalMap,
    ObjectSpaceNormalMap,
    () => new MeshStandardMaterial({ normalMap: texture(200, 60, 220, 255) }),
  ],
  ["lights", true, false, () => new MeshPhongNodeMaterial()],
  [
    "sizeAttenuation",
    true,
    false,
    () => new SpriteMaterial({ color: "red" }),
    (material) => new Sprite(material as SpriteMaterial),
  ],
]

it.each(cases)("draws %s from %s to %s", async (prop, from, to, make, draw = onBall) => {
  const t = await renderTest(() => undefined as unknown as TigaElement, {
    width: size,
    height: size,
    background: "#223344",
  })
  t.scene.fog = new Fog("lime", 1, 9)
  const light = new DirectionalLight("white", 3)
  light.position.set(2, 2, 4)
  const object = draw(make())
  t.scene.add(object, light)
  applyProps(object.material, { [prop]: from })
  await t.render()
  const before = pixels(t)

  applyProps(object.material, { [prop]: to })
  await t.render()
  const changed = pixels(t)

  object.material = make()
  applyProps(object.material, { [prop]: to })
  await t.render()
  const fresh = pixels(t)

  // The flag does something here, or the test would prove nothing. Except
  // premultipliedAlpha: it looks the same when the shader and the blending
  // agree, and wrong when only the blending changed.
  const proves = prop === "premultipliedAlpha" || different(before, fresh) > 10
  expect(proves).toBe(true)
  expect(different(changed, fresh)).toBe(0)
  await t.dispose()
})

it("fades a JSX material that turns transparent later", async () => {
  const [opacity, setOpacity] = createSignal(1)
  const t = await renderTest(
    () =>
      (
        <mesh>
          <boxGeometry />
          <meshBasicMaterial color="white" transparent={opacity() < 1} opacity={opacity()} />
        </mesh>
      ) as TigaElement,
    { camera: new PerspectiveCamera(50, 1, 0.1, 100).translateZ(3) },
  )
  await t.render()
  expect(t.pixel(0.5, 0.5)[0]).toBe(255)
  setOpacity(0.25)
  await t.render()
  const [red] = t.pixel(0.5, 0.5)
  expect(red).toBeGreaterThan(40)
  expect(red).toBeLessThan(160)
  await t.dispose()
})

it("leaves the shader alone for a value it only reads", () => {
  const material = new MeshStandardMaterial({ transparent: true })
  const { version } = material
  applyProps(material, { opacity: 0.5, roughness: 0.2, color: "red", transparent: true })
  // Pipeline state: three compares these itself for every draw.
  applyProps(material, { wireframe: true, depthTest: false, depthWrite: false, visible: false })
  expect(material.version).toBe(version)
  const points = new Points(ball(), new PointsMaterial())
  applyProps(points.material, { size: 3 })
  expect(points.material.version).toBe(0)
})
