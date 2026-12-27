const { sin, cos } = Math
const tau = Math.PI * 2

const maxFlakes = 620

export function snowAnimation(paint, scheduler) {
  let view, request, previous
  let clock = 0

  // The compositor can present snow while the main thread compiles the
  // cabin shaders, draws an aurora or handles a pointer event.
  function tick(now) {
    if (previous !== undefined) clock += Math.min(0.08, (now - previous) / 1000)
    previous = now
    paint(view, clock)
    request = scheduler.requestAnimationFrame(tick)
  }

  return (data) => {
    view = data
    if (view.paused || !view.enabled || !view.active) {
      if (request !== undefined) scheduler.cancelAnimationFrame(request)
      request = previous = undefined
      if (view.active) paint(view, clock)
    } else if (request === undefined) {
      request = scheduler.requestAnimationFrame(tick)
    }
  }
}
const snowTints = ["#eaf6ff", "#f5f6f5", "#fff5e6", "#ffedcf", "#ffe4b5"]

export function snowCount(w, h, portrait) {
  return Math.min(maxFlakes, Math.round((w * h * (portrait ? 280 : 330)) / 1e6))
}

// z is relative proximity to the lens. Only the nearest few flakes
// fall out of focus. Size and settling speed vary even at equal depth.
export function snowProfile(z, size, speed, portrait) {
  const blur = Math.max(0, (z - 0.85) / 0.15)
  const scale = portrait ? 0.76 : 1
  return {
    depth: 21 / (0.7 + z),
    diameter: (1.15 + 2.8 * z + 7.5 * blur) * (0.85 + 0.3 * size) * (portrait ? 0.89 : 1),
    alpha: blur > 0 ? 0.28 - 0.16 * blur : 0.32 + 0.22 * z,
    fall: (12 + 38 * z) * (0.84 + 0.3 * speed) * scale,
    parallax: (0.5 + z * 13) * scale,
    sway: (2 + z * 3.5) * scale,
    soft: blur > 0,
  }
}

// A flake crossing a lantern in screen space only catches its light if
// it is also close in depth. Limit the spill to a few metres per source.
export function snowLight(x, y, depth, lights) {
  let light = 0
  for (const { position, power } of lights) {
    const dz = position.z + depth
    const distance2 = (position.x - x) ** 2 + (position.y - y) ** 2 + dz * dz
    light += Math.max(0, 1 - distance2 / (6 * power)) ** 2
  }
  return Math.min(1, light)
}

// Integrate the shared breeze analytically so gusts stay gentle even
// after a long read. Individual eddies can briefly oppose the wind.
export function snowDrift(t) {
  return 0.24 * t + 0.56 * sin(0.24 * t) + 0.22 * sin(0.41 * t)
}

// Soften the transition well outside the type, including wrapped text.
export function snowVisibility(x, y, boxes, feather) {
  let distance = feather
  for (const box of boxes) {
    distance = Math.min(
      distance,
      Math.max(box.left - x, x - box.right, box.top - y, y - box.bottom),
    )
  }
  const f = Math.max(0, distance / feather)
  return 0.14 + 0.86 * f * f * (3 - 2 * f)
}

// The worker and the main-thread fallback use identical particles and optics.
export function snowPainter(overlay, options = { willReadFrequently: true }) {
  const flurry =
    typeof OffscreenCanvas === "function"
      ? new OffscreenCanvas(36, 36)
      : document.createElement("canvas")
  flurry.width = flurry.height = 36
  // Defocused snow has a diffuse disc instead of a luminous pinpoint.
  const lens = flurry.getContext("2d", { willReadFrequently: true })
  const disc = lens.createRadialGradient(18, 18, 0, 18, 18, 18)
  disc.addColorStop(0, "#e2f2ff")
  disc.addColorStop(0.44, "#e2f2ffc0")
  disc.addColorStop(1, "#e2f2ff00")
  lens.fillStyle = disc
  lens.fillRect(0, 0, 36, 36)
  const ctx = overlay.getContext("2d", options)
  const flakes = Array.from({ length: maxFlakes }, () => ({
    u: Math.random(),
    v: Math.random(),
    z: Math.random() ** 2,
    size: Math.random(),
    speed: Math.random(),
    phase: Math.random() * tau,
    frequency: 0.48 + Math.random() * 0.85,
  }))
  let layout, count
  return (scene, clock) => {
    const { w, h, dpr, boxes, dx, dy, scroll, offset } = scene
    if (scene.layout !== layout) {
      layout = scene.layout
      overlay.width = Math.round(w * dpr)
      overlay.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      count = snowCount(w, h, scene.portrait)
      for (let i = 0; i < count; i++) {
        const f = flakes[i]
        f.profile = snowProfile(f.z, f.size, f.speed, scene.portrait)
      }
    }
    ctx.clearRect(0, 0, w, h)
    if (scene.enabled) {
      const drift = snowDrift(clock)
      const feather = scene.portrait ? 52 : 108
      const focal = h * scene.focalLength
      for (let i = 0; i < count; i++) {
        const { u, v, phase, frequency, profile } = flakes[i]
        const { diameter: d, fall, parallax, sway, soft, alpha } = profile
        const angle = clock * frequency + phase
        // The camera trucks right with the pointer, so snow moves left.
        // Wrap outside the frame to avoid popping at the edges.
        const px = drift * fall + sway * sin(angle) - dx * parallax
        const py = clock * fall + sway * 0.24 * cos(angle) + (dy * 0.52 + scroll) * parallax
        const x = (((u + 1) * (w + 16) + px) % (w + 16)) - 8
        const y = (((v + 1) * (h + 16) + py) % (h + 16)) - 8
        const visibility = snowVisibility(x, y + offset, boxes, feather)
        if (soft) {
          ctx.globalAlpha = alpha * visibility ** 2
          ctx.drawImage(flurry, x - d / 2, y - d / 2, d, d)
          continue
        }
        const unit = profile.depth / focal
        const warmth =
          scene.intensity *
          snowLight(
            (x - w * scene.centerX) * unit,
            (h * scene.centerY - y) * unit,
            profile.depth,
            scene.snowLights,
          )
        ctx.fillStyle = snowTints[Math.round(Math.min(1, warmth) * (snowTints.length - 1))]
        ctx.globalAlpha = alpha * visibility * (1 + 0.54 * warmth)
        ctx.beginPath()
        ctx.ellipse(x, y, d * 0.46, d * 0.54, -0.24 + 0.19 * cos(angle), 0, tau)
        ctx.fill()
      }
    }
    ctx.globalAlpha = 1
  }
}
