import { render } from "@solidjs/web"
import model from "./assets/winter.glb?url"
import snowLight from "./assets/snow-light.webp?url"
import snowGrain from "./assets/winter-grain.webp?url"
import { siteCanvas } from "./surface.mjs"
import { desktop, portrait, frameCamera, softwareRendering } from "./camera.mjs"
import { createWinterRenderer } from "./film.mjs"
import { createSignal, Errored, onCleanup } from "solid-js"
import { useThree, useFrame } from "solid-tiga"
import { useUniform } from "solid-tiga/tsl"
import {
  DoubleSide,
  PerspectiveCamera,
  Vector3,
  TextureLoader,
  SRGBColorSpace,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RedFormat,
  RepeatWrapping,
} from "three"
import { MeshBasicNodeMaterial } from "three/webgpu"
import {
  color,
  mix,
  vertexColor,
  positionWorld,
  cameraPosition,
  normalLocal,
  vec3,
  uv,
  vec2,
  vec4,
  exp,
  dot,
  texture,
  smoothstep,
} from "three/tsl"
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"

// One repeatable noise tile, mipmapped for the wide view and reused at different scales.
function noiseMap() {
  const bytes = new Uint8Array(256 * 256)
  let seed = 347
  for (let i = 0; i < bytes.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    bytes[i] = seed >>> 24
  }
  const map = new DataTexture(bytes, 256, 256, RedFormat)
  map.wrapS = map.wrapT = RepeatWrapping
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return map
}

function pool(x, z, width, depth) {
  const d = positionWorld.xz.sub(vec2(x, z)).div(vec2(width, depth))
  return exp(dot(d, d).negate())
}

export async function mountWinter(scene) {
  const host = document.querySelector("#model")
  const [Canvas, { scene: mountain }, spill, detail] = await Promise.all([
    siteCanvas(),
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(model),
    new TextureLoader().loadAsync(snowLight),
    new TextureLoader().loadAsync(snowGrain),
  ])
  spill.colorSpace = SRGBColorSpace
  detail.wrapS = detail.wrapT = RepeatWrapping
  detail.anisotropy = 4
  // Lygia bake, with separate channels for drifts, ice and timber.
  const relief = (coord) => texture(detail, coord).rgb.sub(0.5)
  const camera = new PerspectiveCamera(46, host.clientWidth / host.clientHeight, 0.1, 130)

  function Winter() {
    const three = useThree()
    const [light, setLight] = createSignal(scene.intensity)
    const intensity = useUniform(light)
    const paint = vertexColor().rgb
    const p = positionWorld
    const grain = noiseMap()
    const noise = (coord) => texture(grain, coord.div(256)).r.sub(0.5)
    const axis = p.x.sub(7).mul(0.82).add(p.z.mul(0.572))
    const depth = p.z.mul(0.82).sub(p.x.sub(7).mul(0.572))
    const surface = vec2(axis, depth.add(p.y))
    const sand = relief(surface.mul(vec2(0.172, 0.204)))
    const wind = relief(surface.mul(vec2(0.43, 0.37)).add(sand.r.mul(0.018)))
    // Wind ripples follow the roof pitch on the cabin and cross the trail
    // on the ground. Mipmapped crystals pick up sparse grazing highlights.
    const crystals = wind.g.add(noise(surface.mul(53)).mul(0.46))
    const powder = crystals.mul(0.37).add(sand.r.mul(0.39)).add(wind.r.mul(0.23)).add(1)
    // Each bevel shares the grain direction of its own plank.
    const board = uv()
    const wood = smoothstep(0, 0.1, board.x)
    // Knots and split fibres are warped in the bake. The wind channel
    // doubles as irregular patches of exposed, greyer wood.
    const fibres = relief(board.mul(vec2(0.43, 0.85)))
    const weathered = smoothstep(-0.11, 0.29, fibres.r.add(fibres.b.mul(0.31)))
    const longGrain = fibres.b.mul(1.66).add(fibres.g.mul(0.13)).add(0.96).max(0.22)
    // The centre of the growth rings is offset from the sawn face. Feed
    // the existing Lygia fibres into the rings to break their concentricity.
    const end = smoothstep(21, 22, board.x)
    const radius = board.sub(vec2(24, 1)).length().add(fibres.b.mul(0.008))
    const rings = mix(
      longGrain,
      radius.mul(264).sin().mul(0.28).add(fibres.b.mul(0.64)).add(0.97),
      end,
    )
    const lamp = pool(1.78, 5.7, 0.87, 0.81).add(pool(5.75, 7.2, 0.96, 1.04))
    const door = pool(3.95, 4.82, 1.86, 2.12)
    const chalet = new MeshBasicNodeMaterial({ side: DoubleSide })
    const irradiance = (x, y, z, power) => {
      const d = vec3(x, y, z).sub(p)
      return dot(normalLocal, d.normalize()).max(0).mul(power).div(dot(d, d).add(0.36))
    }
    const emitters = [
      [5.55, 1.93, 1.76, 10.6],
      [4.18, 1.22, 3.61, 1.23],
      [1.78, 1.06, 5.81, 1.08],
      [5.75, 0.79, 7.32, 1.16],
    ]
    const warm = emitters.map((source) => irradiance(...source)).reduce((a, b) => a.add(b))
    const snowLights = emitters.map((source) => ({ position: new Vector3(), power: source[3] }))
    const sky = color("#86a7d3").mul(normalLocal.y.mul(0.32).add(0.59))
    const bounce = door.mul(0.31).add(lamp.mul(0.25)).add(0.14)
    const eye = cameraPosition.sub(p).normalize()
    const halfDir = eye.add(vec3(-0.805, 0.5, 0.314)).normalize()
    const figure = fibres.r.add(fibres.g.mul(0.42))
    // Damp timber darkens first at the end grain, tread noses and top rail.
    // Keep all variation locked to the planks as the eye moves.
    const exposed = smoothstep(3.18, 3.53, depth)
    const snowLine = smoothstep(0.015, 0.13, p.y.sub(1.34).abs()).oneMinus()
    const splash = smoothstep(0.06, 0.48, p.y).oneMinus()
    const wet = splash
      .add(snowLine)
      .mul(exposed)
      .add(end.mul(0.57))
      .mul(figure.mul(0.68).add(0.82))
      .saturate()
    const varnish = dot(normalLocal, halfDir)
      .max(0)
      .pow(figure.mul(11).add(wet.mul(26)).add(16))
    const pores = figure.mul(0.34).add(0.97).mul(wet.mul(0.25).oneMinus())
    // Project the existing string along each fascia. The spill reaches the
    // adjacent boards while the sources themselves stay small.
    const bulbU = axis.abs().sub(0.09).div(0.176)
    const bulbX = bulbU.round().mul(0.176).add(0.09)
    const bulbY = bulbX.mul(-1.85).add(6.02)
    const bulbs = vec3(axis.abs().sub(bulbX), p.y.sub(bulbY), depth.sub(3.385))
    const bulbSpill = dot(bulbs, bulbs).mul(230).add(1).reciprocal()
    const reveal = depth.sub(3.87).abs()
    const railShade = smoothstep(0.04, 0.19, reveal)
      .oneMinus()
      .mul(smoothstep(1.06, 1.25, p.y))
      .mul(smoothstep(1.22, 1.27, p.y).oneMinus())
    const footing = smoothstep(0.04, 0.34, p.y)
    const underLip = smoothstep(0.19, 0.65, p.y.add(axis.abs().mul(1.85)).sub(6.12)).mul(
      smoothstep(3.27, 3.35, depth),
    )
    const contact = railShade
      .mul(0.52)
      .oneMinus()
      .mul(footing.mul(0.36).add(0.64))
      .mul(underLip.mul(0.59).oneMinus())
    // A thin film above the tread reflects the window along the worn edge.
    const glimmer = normalLocal.y
      .saturate()
      .mul(wet)
      .mul(door)
      .mul(fibres.b.add(0.52))
      .mul(intensity)
    const timber = paint
      .mul(mix(vec3(1), vec3(0.88, 1.31, 1.86), weathered))
      .mul(rings)
      .mul(pores)
      .mul(
        sky.add(
          color("#ffc48b")
            .mul(warm.add(bounce).add(bulbSpill.mul(1.4)))
            .mul(intensity),
        ),
      )
      .mul(contact)
      .add(color("#7394b6").mul(varnish).mul(wet.mul(0.35).add(0.14)))
      .add(color("#ffb877").mul(glimmer).mul(0.21))
    const trail = smoothstep(5.15, 5.48, depth).mul(door).mul(0.28).mul(intensity)
    // Low-angle light catches the wind crust. The cool side of the
    // cornice gets more sky fill than the underside by the wooden fascia.
    const pitch = vec2(depth, axis.abs().mul(0.38).sub(p.y.mul(0.87)))
    const snowpack = relief(pitch.mul(vec2(0.32, 0.12)))
    const crustNoise = relief(pitch.mul(0.63).add(snowpack.r.mul(0.043)))
    // A small difference along the slope catches the lit edge of a drift.
    const ridge = relief(pitch.mul(vec2(0.32, 0.12)).add(vec2(0.01, 0.005))).r
    const edgeLight = snowpack.r.sub(ridge).clamp(-0.19, 0.19)
    const ripple = snowpack.r.mul(0.38).add(crustNoise.r.mul(0.22)).add(edgeLight.mul(0.66))
    const windCrust = crustNoise.g
      .mul(0.45)
      .add(noise(pitch.mul(32)).mul(0.12))
      .add(1)
    const driftLight = normalLocal.y.abs().mul(0.224).add(0.89).add(ripple)
    const roofSurface = smoothstep(0.9, 1.7, p.y).mul(smoothstep(0.08, 0.21, paint.b.sub(paint.r)))
    const eaves = smoothstep(3.32, 3.44, depth).mul(smoothstep(3.58, 3.72, depth).oneMinus())
    const flue = vec2(axis.sub(1.31), depth.add(1.42))
    const lee = flue.sub(vec2(0.24, -0.13))
    const chimneyShade = dot(lee, lee)
      .mul(-2.63)
      .exp()
      .mul(0.38)
      .mul(smoothstep(5.92, 6.54, p.y).oneMinus())
    const cold = paint
      .mul(mix(powder, windCrust, roofSurface))
      .mul(driftLight.max(0.45))
      .mul(chimneyShade.oneMinus())
      .add(color("#ffb275").mul(trail))
      .add(color("#ff9852").mul(eaves).mul(roofSurface).mul(intensity).mul(bulbSpill).mul(0.21))
    chalet.colorNode = mix(cold, timber, wood)
    const lit = new MeshBasicNodeMaterial({ side: DoubleSide })
    const atlas = mountain.getObjectByName("Firs").material.map
    // Project the view ray onto the front windows. Reuse the tree line
    // as a distant reflection without a second scene draw or a cubemap.
    const facingGlass = dot(eye, vec3(-0.572, 0, 0.82)).max(0.05)
    const travel = depth.negate().add(2.64).div(facingGlass).max(0)
    const glassX = axis.add(travel.mul(dot(eye, vec3(0.82, 0, 0.572))))
    const glassY = p.y.add(travel.mul(eye.y))
    const glass = smoothstep(2.6, 2.67, depth)
      .oneMinus()
      .mul(smoothstep(0.27, 0.47, glassY))
    const fresnel = facingGlass.oneMinus().pow(5).mul(0.94).add(0.055)
    const reflectedUV = vec2(
      glassX.mul(0.76).add(eye.x.mul(3)).fract(),
      glassY.mul(-0.16).add(0.86).add(eye.y.mul(-0.69)).clamp(0.002, 0.998).mul(0.44).add(0.445),
    )
    const silhouette = texture(atlas, reflectedUV).a
    const frame = glassX.div(0.73).fract().sub(0.5).abs()
    const frostDetail = relief(vec2(glassX, glassY).mul(0.74))
    const frost = smoothstep(0.365, 0.51, frame.add(frostDetail.r.mul(0.21)))
      .mul(0.54)
      .add(
        smoothstep(0.48, 0.84, glassY.add(frostDetail.r.mul(0.32)))
          .oneMinus()
          .mul(0.59),
      )
      .mul(frostDetail.g.mul(0.96).add(0.84))
      .saturate()
    const skyReflection = mix(color("#637e99"), color("#122536"), silhouette)
    const reflections = skyReflection
      .mul(fresnel.add(0.081))
      .add(color("#a1c3d8").mul(frost).mul(0.35))
      .mul(glass)
    // The illuminated back wall sits behind the sofa and pendant lamps.
    // Vary the lining independently so the filaments stay bright.
    const wall = smoothstep(1.34, 1.5, depth).oneMinus()
    const lining = relief(vec2(axis, p.y).mul(vec2(0.43, 0.14)).yx)
    const room = mix(vec3(1), vec3(0.84, 0.62, 0.51).mul(lining.b.mul(0.39).add(1)), wall)
    const mullion = smoothstep(0.33, 0.49, frame).mul(0.18).add(frost.mul(0.39)).mul(glass)
    const bulbMask = smoothstep(3.28, 3.33, depth).mul(smoothstep(3.42, 3.53, depth).oneMinus())
    const core = dot(bulbs, bulbs).mul(-910).exp().mul(2.7).add(0.34)
    const glow = noise(vec2(axis.mul(31), p.y.mul(1.78)))
      .mul(0.085)
      .add(1.52)
      .mul(mix(1, core, bulbMask))
    const reflection = color("#142a42").mul(noise(surface.mul(5)).mul(0.24).add(1))
    lit.colorNode = paint
      .mul(intensity)
      .mul(glow)
      .mul(room)
      .mul(glass.mul(0.084).add(mullion).oneMinus())
      .add(reflection.mul(intensity.oneMinus().saturate()))
      .add(reflections)
    // The orthographic Cycles pass spans twelve metres around (4, 5).
    // Use the same world coordinates even as the parallax camera moves.
    const snow = new MeshBasicNodeMaterial({ side: DoubleSide })
    const st = vec2(p.x.add(2), p.z.negate().add(11)).div(12)
    const edge = st.sub(0.5).abs()
    const fade = smoothstep(0.397, 0.499, edge.x.max(edge.y)).oneMinus()
    const cast = texture(spill, st)
      .rgb.mul(fade)
      .mul(intensity)
      .mul(vec3(1.92, 1.68, 1.48))
    // Perturb the normal in world space so the shallow shadows follow
    // the wind-packed ridges when the camera moves.
    const grainSlope = sand.r.mul(0.019).add(wind.r.mul(0.005))
    const displaced = p.add(vec3(0, grainSlope, 0))
    const snowNormal = displaced.dFdx().cross(displaced.dFdy()).normalize()
    const rim = dot(snowNormal, vec3(-0.805, 0.5, 0.314)).abs()
    const sheen = smoothstep(0.26, 0.49, crystals).mul(rim).mul(0.105)
    const skySnow = paint.mul(rim.mul(0.56).add(0.51))
    const compression = smoothstep(0.017, 0.071, paint.g)
    // A buried post blocks both skylight and reflected lantern light.
    const socket = pool(1.78, 5.7, 0.185, 0.157).add(pool(5.75, 7.2, 0.18, 0.164))
    const glint = dot(snowNormal, halfDir).abs().pow(23).mul(crystals.add(0.45).max(0))
    snow.colorNode = skySnow
      .add(cast.mul(compression.mul(0.61).add(0.39)))
      .mul(powder)
      .add(color("#bfdffc").mul(sheen.add(glint.mul(0.062))))
      .mul(socket.mul(0.78).oneMinus())
    const peaks = new MeshBasicNodeMaterial({ side: DoubleSide })
    // One UV-space bake shared with Cycles includes the valley mist and
    // rock lighting. Additional screen-space fog would wash out the far crest.
    const alpine = mountain.getObjectByName("Summits").material.map
    const rock = texture(alpine).rgb
    const fracture = relief(vec2(p.x.add(p.y.mul(0.24)).mul(0.39), p.y.mul(0.092)))
    peaks.colorNode = rock.mul(
      fracture.r
        .mul(0.62)
        .mul(smoothstep(0.065, 0.25, rock.g).oneMinus())
        .add(1),
    )
    const trees = new MeshBasicNodeMaterial({ side: DoubleSide, alphaTest: 0.36 })
    const needle = texture(atlas)
    const distance = p.z.negate().add(1.8).div(21.8).saturate()
    const mist = distance
      .mul(0.73)
      .add(0.006)
      .add(smoothstep(0, 4, p.y).oneMinus().mul(distance).mul(0.18))
    const scattered = smoothstep(0, 3.9, p.y).oneMinus().mul(distance.oneMinus()).mul(0.185)
    // Match the diffuse sky fill on the frosted texels. Blend a small
    // share of the neighbouring radiance through the thin snow layer.
    const crust = smoothstep(0.033, 0.13, needle.r)
    const transmission = texture(atlas, uv().add(vec2(0.0012, 0.001))).rgb
    const twigs = relief(vec2(p.x.add(p.z.mul(0.56)), p.y).mul(0.85))
    const surfaceColor = mix(needle.rgb, transmission, crust.mul(0.095)).mul(
      twigs.r.mul(0.43).add(twigs.g.mul(0.21)).mul(crust).add(1),
    )
    // Recover a little of the ice lost when fine branches are mipmapped.
    // Keep this lift inside the atlas snow mask, away from dark needles.
    const frostLight = crust.mul(0.78).add(1.47)
    const needles = surfaceColor.mul(paint).mul(frostLight).add(color("#304968").mul(scattered))
    const lightOnTips = lamp.add(door).mul(intensity).mul(p.y.mul(-0.82).exp()).mul(0.57)
    const faceNormal = p.dFdx().cross(p.dFdy()).normalize()
    const facing = dot(faceNormal, cameraPosition.sub(p).normalize()).abs()
    trees.colorNode = vec4(
      mix(needles.add(color("#ec7833").mul(lightOnTips)), color("#426f94"), mist),
      needle.a.mul(smoothstep(0.025, 0.205, facing)),
    )
    const palette = {
      Chalet: chalet,
      Firelight: lit,
      Snowfield: snow,
      Summits: peaks,
      Firs: trees,
      Foothills: trees,
    }
    const materials = new Set()
    mountain.traverse((o) => {
      if (!o.isMesh) return
      materials.add(o.material)
      o.material = palette[o.name]
    })
    for (const m of materials) m.dispose()
    scene.setLevel = setLight
    scene.refresh = () => three.invalidate()
    let x = 0,
      y = 0,
      push = 0
    let layout = scene.portrait
    scene.update = (dx, dy, scroll) => {
      if (dx === x && dy === y && scroll === push && layout === scene.portrait) return
      // Skip subpixel changes in the long tail of the camera spring.
      const viewDelta = Math.max(Math.abs(dx - x), Math.abs(dy - y), 2 * Math.abs(scroll - push))
      if (layout === scene.portrait && viewDelta < 0.006) return
      x = dx
      y = dy
      push = scroll
      layout = scene.portrait
      three.invalidate()
    }
    // Tiga sizes the camera before ticking the frame, including the first
    // draw with reduced motion. Never resize the backing store for motion.
    function compose() {
      frameCamera(camera, scene.portrait ? portrait : desktop, x, y, push, scene.overscan)
      // Send the window, porch and lantern positions to the snow in camera
      // space. Reproject only when the view changes, without a GPU readback.
      for (const [i, { position }] of snowLights.entries()) {
        const [lx, ly, lz] = emitters[i]
        position.set(lx, ly, lz).applyMatrix4(camera.matrixWorldInverse)
      }
      scene.snowLights = snowLights
      const projection = camera.projectionMatrix.elements
      scene.focalLength = projection[5] * 0.5
      scene.centerX = 0.5 - projection[8] * 0.5
      scene.centerY = 0.5 + projection[9] * 0.5
    }
    let firstPaint = 0
    let swap = 0
    useFrame(
      () => {
        compose()
        if (!firstPaint && !host.classList.contains("live")) {
          // Keep the still behind the canvas until the compositor has shown the
          // first frame. Swapping both at once can leave the sky without its
          // mountains for a moment. The camera rests until then.
          firstPaint = requestAnimationFrame(() => {
            host.classList.add("drawn")
            swap = setTimeout(() => {
              host.classList.add("live")
              scene.redraw()
            }, 200)
          })
        }
      },
      { autoInvalidate: false },
    )
    onCleanup(() => {
      cancelAnimationFrame(firstPaint)
      clearTimeout(swap)
      scene.update = null
      scene.setLevel = null
      scene.refresh = null
      scene.snowLights = []
      atlas.dispose()
      alpine.dispose()
      spill.dispose()
      detail.dispose()
      grain.dispose()
      for (const m of new Set(Object.values(palette))) m.dispose()
      mountain.traverse((o) => o.geometry?.dispose())
    })
    return <primitive object={mountain} />
  }
  render(
    () => (
      <Errored
        fallback={(error) => {
          scene.fallback(error())
          return null
        }}
      >
        <Canvas
          camera={camera}
          gl={createWinterRenderer}
          flat
          fallback="webgl2"
          dpr={[1, 1.5]}
          onCreated={({ renderer }) => {
            scene.software = softwareRendering(renderer.backend)
          }}
        >
          <Winter />
        </Canvas>
      </Errored>
    ),
    host,
  )
}
