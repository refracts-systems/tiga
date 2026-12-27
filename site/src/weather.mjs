import { snowPainter } from "./snow.mjs"
import { cachedView, damp, skyStops } from "./camera.mjs"

// The sky is behind the GLB. Falling snow is composited in front of it.
const tau = Math.PI * 2
const enabled = (button) => button.getAttribute("aria-pressed") === "true"
const { sin, cos, exp } = Math

function curtain() {
  const ray = document.createElement("canvas")
  ray.width = 1
  ray.height = 300
  const ctx = ray.getContext("2d", { willReadFrequently: true })
  const grad = ctx.createLinearGradient(0, 0, 0, 300)
  for (const [at, alpha] of [
    [0, 0],
    [0.19, 0.04],
    [0.47, 0.17],
    [0.63, 0.34],
    [0.73, 0.51],
    [0.79, 0.64],
    [0.825, 0.66],
    [0.86, 0.57],
    [0.91, 0.27],
    [0.95, 0.086],
    [1, 0],
  ]) {
    grad.addColorStop(at, "rgba(255,255,255," + alpha + ")")
  }
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 1, 300)
  const pixels = ctx.getImageData(0, 0, 1, 300).data
  return Float32Array.from({ length: 300 }, (_, i) => pixels[i * 4 + 3] / 255)
}

function aura(ctx, x, y, r, color) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, "rgba(" + color + ",.85)")
  g.addColorStop(0.24, "rgba(" + color + ",.34)")
  g.addColorStop(1, "rgba(" + color + ",0)")
  ctx.fillStyle = g
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r)
}

// Leave room for the actions on short phones. The roof begins near 56%
// of the frame, so keep the bright rim above it even when text wraps.
export function auroraInset(buttonBottom, height) {
  return Math.min(0.024, Math.max(0, buttonBottom / height + 0.03 - 0.512))
}

// The screen-space arc follows the horizon. Filaments move inside it
// without carrying the entire band through the reading area.
export function auroraProfile(x, t, portrait, column = {}) {
  const a = (x - 0.76) * 9.2 + t * 0.058
  const bend = sin(a + 0.47 * sin(0.78 * a - 0.031 * t))
  const fold = sin(2.1 * a - 0.051 * t + 0.62 * bend)
  const phase = x + 0.009 * bend + t * 0.00082
  const shafts = sin(phase * 182) * 0.066 + cos(phase * 351) * 0.043 + sin(phase * 637) * 0.027
  const offset = x - (portrait ? 0.67 : 0.775)
  const arc = portrait ? 0.512 + 0.105 * offset ** 2 : 0.19 + 0.8 * offset ** 2
  const wave = 0.015 * bend + 0.008 * fold + 0.003 * sin(33 * x - 0.085 * t)
  const edge = arc + wave * (portrait ? 0.31 : 1)
  const width = portrait ? 0.46 : 0.248
  const strength =
    exp(-((offset / width) ** 2)) * (0.6 + shafts + 0.067 * sin(48 * phase) + 0.041 * bend)
  const length = (portrait ? 0.145 : 0.304) * (1 + 0.14 * cos(a) + 0.085 * fold + shafts)
  column.edge = edge
  column.strength = strength
  column.length = length
  return column
}

function skyPainter(canvas) {
  // Bake the opacity curve once. Adjacent colours share a shear, so we
  // can composite two veils instead of drawing thousands of tiny images.
  const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true })
  // Skew a complete curtain once. Skewing individual strips leaves fine seams.
  const veil = document.createElement("canvas")
  const rays = veil.getContext("2d", { willReadFrequently: true })
  const opacity = curtain()
  let buffer, backdrop
  const columns = []
  const layers = [
    { color: [56, 71, 157], lift: -0.048, power: 0.32, scale: 1.16, slant: 0.36 },
    { color: [20, 172, 166], lift: 0.018, power: 0.6, scale: 1.11, slant: 0.36 },
    { color: [10, 237, 142], lift: -0.002, power: 0.65, scale: 0.94, slant: 1 },
    { color: [100, 221, 96], lift: 0.002, power: 0.22, scale: 0.59, slant: 1 },
  ]
  // The same stars on every load, so a reload returns to the same sky.
  let seed = 347
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32
  const stars = Array.from({ length: 1000 }, () => [random(), random(), random() ** 5])
  return function draw(t, dx, dy, brightness, portrait, insetY = 0) {
    const w = canvas.width,
      h = canvas.height
    if (!w || !h) return
    const base = portrait ? 0.49 : 0.28
    // Only the curtains and stars move. Restore the stationary gradients
    // in one copy, even when pointer motion also needs a full scene render.
    if (
      !backdrop ||
      backdrop.width !== w ||
      backdrop.height !== h ||
      backdrop.portrait !== portrait ||
      backdrop.brightness !== brightness ||
      backdrop.insetY !== insetY
    ) {
      ctx.globalCompositeOperation = "source-over"
      ctx.globalAlpha = 1
      const gradient = ctx.createLinearGradient(0, 0, 0, h)
      for (const [at, hex] of skyStops(portrait)) gradient.addColorStop(at, hex)
      ctx.fillStyle = gradient
      ctx.fillRect(0, 0, w, h)
      ctx.globalCompositeOperation = "lighter"
      ctx.globalAlpha = brightness * (portrait ? 0.072 : 0.143)
      aura(ctx, w * 0.735, h * (portrait ? 0.51 + insetY : 0.181), w * 0.32, "18,212,157")
      ctx.globalAlpha = brightness * 0.102
      aura(ctx, w * 0.96, h * base, w * 0.31, "102,96,174")
      backdrop = {
        width: w,
        height: h,
        portrait,
        brightness,
        insetY,
        pixels: ctx.getImageData(0, 0, w, h),
      }
    } else {
      ctx.putImageData(backdrop.pixels, 0, 0)
    }
    ctx.globalCompositeOperation = "lighter"
    if (brightness > 0) {
      const n = Math.min(680, Math.ceil(w * 0.72))
      const height = Math.min(380, Math.ceil(h * 0.57))
      const inset = Math.ceil(n * 0.16)
      if (veil.width !== n + inset * 2 || veil.height !== height) {
        veil.width = n + inset * 2
        veil.height = height
        buffer = rays.createImageData(veil.width, height)
      }
      // Draw the four tints from a shared arc. The upper curtain fades
      // into the sky while the lower edge retains a fine green rim.
      const stretch = portrait ? 0.44 : 1
      for (let i = 0; i < veil.width; i++) {
        columns[i] = auroraProfile((i - inset) / n - dx * 0.004, t, portrait, columns[i])
      }
      const pixels = buffer.data
      const stride = buffer.width * 4
      for (let pair = 0; pair < layers.length; pair += 2) {
        pixels.fill(0)
        let bottom = 0
        const shear = (portrait ? 0.042 : 0.115) * layers[pair].slant
        for (let layer = pair; layer < pair + 2; layer++) {
          const { color, lift, power, scale } = layers[layer]
          for (let i = 0; i < veil.width; i++) {
            const { edge, strength, length } = columns[i]
            const line = edge + lift * stretch + dy * 0.004 + insetY
            const size = height * length * scale * (1 - 8 * insetY)
            const top = height * line - 0.815 * size
            const end = Math.min(height, top + size - 0.5)
            const gain = brightness * strength * power * (portrait ? 0.86 : 1)
            if (gain < 0.002) continue
            bottom = Math.max(bottom, end)
            const start = Math.max(0, Math.ceil(top - 0.5))
            let p = start * stride + i * 4
            for (let y = start; y < end; y++, p += stride) {
              const a = gain * opacity[Math.floor(((y + 0.5 - top) * 300) / size)]
              pixels[p] += color[0] * a
              pixels[p + 1] += color[1] * a
              pixels[p + 2] += color[2] * a
              pixels[p + 3] = 255
            }
          }
        }
        // Include the transparent row used by bilinear sampling at the rim.
        const rows = Math.min(height, Math.ceil(bottom) + 1)
        rays.putImageData(buffer, 0, 0, 0, 0, veil.width, rows)
        ctx.globalAlpha = 1
        ctx.setTransform(1, 0, shear, 1, -shear * h * base, 0)
        ctx.drawImage(
          veil,
          0,
          0,
          veil.width,
          rows,
          (-inset * w) / n,
          0,
          (veil.width * w) / n,
          (h * rows) / height,
        )
      }
      ctx.resetTransform()
    }
    ctx.fillStyle = "#d5f4ff"
    const starCount = Math.min(stars.length, Math.floor((w * h) / 950))
    for (let i = 0; i < starCount; i++) {
      const [x, y, v] = stars[i]
      ctx.globalAlpha = (0.19 + v * 0.4 + 0.038 * sin(t * 0.32 + x * 72)) * Math.min(1, 3 * (1 - y))
      const px = w * (x + 0.004 * dx),
        py = h * y * (base + 0.2)
      ctx.beginPath()
      ctx.arc(px, py, 0.44 + 0.93 * v, 0, tau)
      ctx.fill()
      if (v > 0.97) {
        ctx.fillRect(px - 0.4, py - 3, 0.8, 6)
        ctx.fillRect(px - 3, py - 0.4, 6, 0.8)
      }
    }
    ctx.globalAlpha = 1
  }
}

// Send only a changed view to the snow worker. It owns the canvas and
// schedules frames independently of the three.js and aurora passes.
function snowLayer(canvas, touch) {
  let worker, paint, last, lastClock
  function fallback() {
    worker?.terminate()
    worker = null
    // A transferred canvas cannot acquire a main-thread context again.
    const local = canvas.cloneNode(false)
    canvas.replaceWith(local)
    paint = snowPainter(local)
    if (last) paint(last, lastClock)
  }
  if (touch) {
    // Chrome on an Android phone showed the worker's canvas as solid white, over
    // the whole scene. A phone has few flakes, so a plain canvas will do.
    paint = snowPainter(canvas, {})
  } else if (typeof Worker === "function" && canvas.transferControlToOffscreen) {
    try {
      worker = new Worker(new URL("./snow.worker.mjs", import.meta.url), { type: "module" })
      worker.addEventListener("error", fallback, { once: true })
      const surface = canvas.transferControlToOffscreen()
      worker.postMessage({ canvas: surface }, [surface])
    } catch {
      fallback()
    }
  } else {
    paint = snowPainter(canvas)
  }
  return (view, clock, dirty) => {
    if (worker) {
      if (dirty) {
        last = view
        lastClock = clock
        worker.postMessage(view, [])
      }
    } else if (view.active && (view.enabled || dirty)) {
      paint(view, clock)
    }
  }
}

export function weather() {
  const host = document.querySelector("#landscape")
  const model = document.querySelector("#model")
  const sky = document.querySelector("#sky")
  const paintSky = skyPainter(sky)
  const hero = document.querySelector(".hero")
  const actions = hero.querySelector(".intro .actions")
  const touch = matchMedia("(hover: none)").matches
  const drawSnow = snowLayer(document.querySelector("#weather"), touch)
  const view = { layout: 0, active: true }
  let dirty = true
  const lights = document.querySelector("#lamps")
  const snow = document.querySelector("#snow")
  const aurora = document.querySelector("#aurora")
  const pause = document.querySelector("#pause")
  const slider = document.querySelector("#brightness")
  const readout = document.querySelector("output")
  const reduced = matchMedia("(prefers-reduced-motion: reduce)")
  const mobile = matchMedia("(max-width:710px), (max-aspect-ratio:4/5)")
  const reading = document.querySelectorAll("header, .intro, .scene-bar, .experiment > div")
  let scrollLimit
  const scene = {
    intensity: 1,
    software: false,
    snowLights: [],
    focalLength: 1,
    centerX: 0.5,
    centerY: 0.5,
    portrait: mobile.matches,
    update: null,
    setLevel: null,
    refresh: null,
    fallback(error) {
      model.classList.remove("drawn", "live")
      model.dataset.error = String(error)
      slider.disabled = true
      lights.disabled = true
      readout.value = "Still preview"
      const code = /TIGA_E\d+/.exec(String(error))?.[0]
      document.querySelector(".experiment p").textContent =
        `The live renderer is unavailable${code ? ` (${code})` : ""}. ` +
        "The still shows the cabin at full brightness. Snow and aurora controls remain active."
      scene.update = null
      scene.setLevel = null
      scene.refresh = null
      scene.snowLights = []
    },
  }
  let w,
    h,
    active = true,
    paused = reduced.matches,
    clock = 0,
    previous = 0,
    skyTime = -1
  let slowFrames = 0
  let insetY = 0
  let slow = false
  // Without a pointer the camera only moves with the scroll. The compositor can
  // do that, so a phone draws the cabin once and keeps the still behind it.
  let lightweight = touch
  model.classList.toggle("held", lightweight)
  const pan = { value: 0, velocity: 0 }
  const tilt = { value: 0, velocity: 0 }
  const dolly = { value: 0, velocity: 0 }
  let tx = 0,
    ty = 0,
    request = 0
  function redraw() {
    dirty = true
    skyTime = -1
    if (active && !request) request = requestAnimationFrame(frame)
  }
  scene.redraw = redraw
  function drawSky() {
    const dy = tilt.value - dolly.value
    paintSky(clock, pan.value * 0.48, dy * 0.42, enabled(aurora) ? 1 : 0, scene.portrait, insetY)
    skyTime = clock
  }
  function frame(now) {
    request = 0
    if (!active) return
    const dt = previous ? Math.min(0.25, (now - previous) / 1000) : 0
    previous = now
    const live = scene.update && model.classList.contains("live")
    if (live && !paused && !slow) {
      // Idle frames are cheap even on very slow GPUs. Switching back on
      // idle would stall the next pointer move all over again.
      slowFrames = dt > 0.055 ? slowFrames + 1 : Math.max(0, slowFrames - 1)
      if (scene.software || slowFrames >= 3) {
        slow = lightweight = true
        model.classList.add("held")
        scene.update(0, 0, 0)
        dirty = true
      }
    }
    if (!paused) clock += dt
    const offset = Math.min(scrollLimit, Math.max(0, window.scrollY))
    if (!paused && live) {
      const step = Math.min(0.08, dt)
      const progress = Math.min(1, offset / h)
      damp(pan, tx, step, 6)
      damp(tilt, ty, step, 6)
      damp(dolly, progress * progress * (3 - 2 * progress), step, 8)
    }
    const dx = pan.value,
      dy = tilt.value,
      scroll = dolly.value
    if (live && !lightweight) scene.update(dx, dy, scroll)
    if (skyTime < 0 || (enabled(aurora) && clock - skyTime > (slow ? 0.2 : 0.1))) {
      drawSky()
    }
    const changed =
      dirty || view.dx !== dx || view.dy !== dy || view.scroll !== scroll || view.offset !== offset
    if (changed) {
      const { x, y, scale } =
        lightweight && live ? cachedView(dx, dy, scroll, scene.portrait) : { x: 0, y: 0, scale: 1 }
      if (lightweight) {
        model.style.transform =
          scale === 1 ? "" : `translate3d(${100 * x}%, ${100 * y}%, 0) scale(${scale})`
      }
      Object.assign(view, {
        dx,
        dy,
        scroll,
        offset,
        active,
        paused,
        enabled: enabled(snow),
        intensity: scene.intensity,
        focalLength: scene.focalLength * scale,
        centerX: 0.5 + x + (scene.centerX - 0.5) * scale,
        centerY: 0.5 + y + (scene.centerY - 0.5) * scale,
        snowLights: scene.snowLights,
      })
    }
    drawSnow(view, clock, changed)
    dirty = false
    if (!paused && !request) request = requestAnimationFrame(frame)
  }
  function size() {
    w = host.clientWidth
    h = host.clientHeight
    const dpr = Math.min(1.6, window.devicePixelRatio)
    const width = Math.min(1600, Math.round(w * dpr))
    const height = Math.round((h * width) / w)
    // Setting either side clears the canvas to black, even to the same value.
    const cleared = sky.width !== width || sky.height !== height
    if (cleared) {
      sky.width = width
      sky.height = height
    }
    scene.portrait = mobile.matches
    Object.assign(view, { w, h, dpr, portrait: scene.portrait })
    view.layout++
    const origin = hero.getBoundingClientRect().top
    scrollLimit = Math.max(0, host.parentElement.clientHeight - h)
    view.boxes = Array.from(reading, (element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect()
      return { left, right, top: top - origin, bottom: bottom - origin }
    })
    insetY =
      scene.portrait && h > 0 ? auroraInset(actions.getBoundingClientRect().bottom - origin, h) : 0
    // A resize observer runs after this frame's callbacks and before its
    // paint. Waiting for the next one would show the empty canvas.
    if (cleared) drawSky()
    redraw()
  }
  function setLight(v) {
    scene.intensity = v
    slider.value = String(v)
    lights.setAttribute("aria-pressed", String(v > 0))
    readout.value = v.toFixed(2)
    scene.setLevel?.(v)
    redraw()
  }
  function motion(value) {
    paused = value
    previous = 0
    if (view.enabled && paused) {
      view.paused = true
      drawSnow(view, clock, true)
    }
    pause.setAttribute("aria-label", paused ? "Resume motion" : "Pause motion")
    redraw()
  }
  slider.addEventListener("input", () => setLight(slider.valueAsNumber))
  lights.addEventListener("click", () => setLight(enabled(lights) ? 0 : 1))
  for (const button of [snow, aurora])
    button.addEventListener("click", () => {
      button.setAttribute("aria-pressed", String(!enabled(button)))
      redraw()
    })
  pause.addEventListener("click", () => motion(!paused))
  // A phone can drop the picture of a tab in the background.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) scene.refresh?.()
  })
  reduced.addEventListener("change", () => motion(reduced.matches))
  host.parentElement.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse" || e.buttons) return
    tx = Math.max(-1, Math.min(1, (e.clientX / w) * 2 - 1))
    ty = Math.max(-1, Math.min(1, (e.clientY / h) * 2 - 1))
  })
  host.parentElement.addEventListener("pointerleave", (e) => {
    if (e.pointerType !== "mouse") return
    tx = 0
    ty = 0
  })
  new IntersectionObserver(([entry]) => {
    active = entry.isIntersecting
    if (!active) {
      view.active = false
      drawSnow(view, clock, true)
    }
    previous = 0
    redraw()
  }).observe(host)
  const observer = new ResizeObserver(size)
  observer.observe(host)
  for (const element of reading) observer.observe(element)
  size()
  motion(paused)
  // The gradient behind the canvases is already this sky. Bring the stars, the
  // aurora and the snow up over it once the text has its final size.
  const settled = new Promise((resolve) => setTimeout(resolve, 600))
  Promise.race([document.fonts.ready, settled]).then(() => host.classList.add("awake"))
  return scene
}
