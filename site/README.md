# Tiga site

Astro generates static pages in `site/dist`. The workspace catalog pins the
site to the published `0.3.1` versions of `solid-tiga`, `@solid-tiga/web` and
`@solid-tiga/vite`. The Vite plugin compiles client-only JSX. The reading
surface, code and navigation are static HTML.

Run these commands from the repository root after installing dependencies.

```sh
pnpm --filter @solid-tiga/site dev
pnpm --filter @solid-tiga/site build
pnpm --filter @solid-tiga/site test
pnpm --filter @solid-tiga/site preview
```

The tests check the built links, release pins, migration replay and binary glTF.
`pnpm build:examples` also builds and tests the site.

After a build, two scripts run the examples in headless Chrome, drawn on the CPU:
`node scripts/sweep.mjs` for every page, and `node scripts/sweep-play.mjs` for the
code editor at `/play/`. Both take `--webgl`, `--phone` and words from an address.

`node scripts/make-cards.mjs` draws the pictures a shared link shows, in `public/cards/`. Run it
after a build when a still, a demo or the home page looks different.

## Deploy

The site is files only: a Cloudflare Worker without code. `cloudflare.config.ts` names it,
`public/_headers` has the cache rules, and the build writes `dist/_redirects` from `moved` in
`src/library.mjs`. Sign in once with `cf auth login`. This builds, tests and deploys:

```sh
pnpm --filter @solid-tiga/site run deploy
```

`cf deploy ./dist --dry-run`, run in `site/`, checks a build without an upload. To undo a deploy,
check out the commit before it and deploy again.

The Worker is `solid-tiga-docs`, at `solid-tiga.xyz` and `www`. A redirect rule of the zone sends
`www` to the bare domain. A deploy goes live at once. The older `solid-tiga-site`, a Worker with a
Durable Object, has no address any more.

## Winter scene

The [art direction and review prompt](scene/brief.md) describes the reference
dimensions and browser checks. The editable Blender 5.3 file is `scene/winter.blend`.
Render the Landing camera in Cycles with a transparent sky to inspect the
geometry, materials and four warm lights. The six meshes share one GLB with
point colors and two packed textures. Near trees use overlapping sprays
and thin curved snow surfaces. The atlas holds four branch profiles, four
distant silhouettes and a strip of snow and needle clusters. A column scan
finds the top of the foliage. The texture generator limits snow to the upper
36% of the supporting cluster. The closest boughs also bend under the load.

The two ridges share a relief map. The mesh and texture generators sample
the same rock faces. Slope, curvature, altitude and shelter from westerly
winds determine where snow settles. The map includes grazing moonlight and
valley mist integrated along the view from Landing. Sample it once in TSL
without adding a second layer of fog. Revisit the bake for a wider camera move.

The ground mesh gains extra triangles only near the boot prints. The roof
holds a deeper drift on the sheltered side. Two short runs of closely spaced
vertices form the lips and recesses of a fractured snow crust near the flue
and lower down the pitch. TSL adds wind ripples and a grazing sheen to the snow.
Local board UVs carry the grain around the bevels. Negative U marks non-wood
surfaces. On sawn ends, the shader reads the distance from (24, 1) in glTF
UVs to place the pith. Damp timber picks up the window light on the steps.
The glass uses the forest atlas for a view-dependent reflection.
Cycles uses roughness 0.89 and subsurface weight 0.055 for the snow on the
firs. The browser approximates scattering by sampling nearby texels.
Forest positions use signed normalized shorts with a node scale of 32.
The shader reads world positions so the haze stays at the correct depth.
A uniform drives the windows and the light on the snow. Separate canvases
composite the aurora and snowfall. The snow pass uses camera-space depth
to vary speed, focus and parallax. It compares each focused flake with the
same four lights as the cabin shader, so switching off the lamps also
removes their tint from the flakes. A soft mask follows the text and controls
as the reader scrolls. It measures their bounds on resize.

Where available, a dedicated worker drives the snow canvas with its own
animation clock. The main thread sends changes to the view, lights and
controls. Pausing, hiding the scene or switching off Snow stops the worker's
frame requests. Browsers without transferable canvases use the same painter
on the page. The aurora shares a cached opacity curve across four colours
and composites each pair of colours in one draw.

On a recognized software rasterizer or after repeated frames over 55 ms,
the page keeps the full-resolution
cabin view and moves that layer in the compositor for the rest of the
visit. Snow and sky still move independently. Changing the lights or
resizing the viewport continues to render the model. This avoids a burst
of GPU work each time the pointer moves on a slow device.

The WebP previews include space outside the visible frame. The CSS crop and
camera view offset share the same anchor and field in `src/camera.mjs`.
To refresh them after geometry or shader changes, call `mountWinter` with
`overscan: true` on the scene, light intensity 1 and motion paused. Capture
only the transparent model at 2560 × 1200 with `portrait: false` for
`winter.webp` and 1360 × 1600 with `portrait: true` for `winter-small.webp`.
Both captures use 40 pixels per scene unit at the reference plane.

### Material texture and camera

The checked-in `public/winter-grain.png` is a repeating data texture.
Red holds wind relief, green holds fine ice and blue holds wood grain,
knots and checks. The Cycles material uses the same blue channel. Pass
`grain` when refreshing the packed copy in Blender after changing the tile.
The website loads the tile separately, so the GLB packer omits that copy.
Leave it in the default data color space. To rebake, run
`pnpm --filter @solid-tiga/site exec vite --host 127.0.0.1`, open
`/scene/materials.html` on that server, and save the PNG over the existing
file. This standalone tool loads Lygia's periodic noise GLSL and its math
helpers from the installed package. The website ships the resulting pixels.
Review [Lygia's licensing](https://lygia.xyz/license) before commercial use
of the bake tool.

`src/film.mjs` uses the pmndrs `postprocessing` package for the paired
Gaussian weights and the 32³ color lookup texture. Tiga drives a single
Three.js RenderPipeline on both WebGPU and WebGL 2. The two blur passes run
at one quarter of each screen dimension. Bright warm pixels feed the blur
before grading so a bright snowy ridge stays crisp. The lookup works in a
square-root domain with headroom for the lamps. Preserve the coverage alpha
when compositing the transparent skyline over the separate aurora canvas.

### Blender inspection

Run this example in PowerShell from the repository root with Baku 0.7.5.
It opens the current file in a dedicated session and saves a candidate outside
the site directory. Pass only the names of the meshes being revised in `only`.
Omit `only` to refresh all six meshes. The script also updates the preview
materials and lights. The camera and other scene objects are preserved.

```powershell
node site/scene/alpine-map.mjs
$session = "tiga-winter-$PID"
$ba = "$env:USERPROFILE/AppData/Local/baku/current/bin/ba.exe"
$paths = @{
  blend = "$PWD/node_modules/tiga-candidate.blend"
  glb = "$PWD/node_modules/tiga-candidate.glb"
  spruce = "$PWD/site/scene/spruce.png"
  alpine = "$PWD/site/scene/alpine.png"
  grain = "$PWD/site/public/winter-grain.png"
  only = @("Firs", "Foothills", "Summits")
} | ConvertTo-Json -Compress
& $ba --session $session session.open --path "$PWD/site/scene/winter.blend"
& $ba --session $session script site/scene/winter.mjs --root . --params $paths
& $ba --session $session scene.validate
$ridge = @{
  wide = "$PWD/node_modules/tiga-review.png"
  detail = "$PWD/node_modules/tiga-peaks.png"
  samples = 8
} | ConvertTo-Json -Compress
& $ba --session $session script site/scene/ridge-review.mjs --root . --params $ridge --timeout_ms 300000
$views = @{
  tree = "$PWD/node_modules/tree.png"
  detail = "$PWD/node_modules/detail.png"
  top = "$PWD/node_modules/top.png"
  side = "$PWD/node_modules/side.png"
} | ConvertTo-Json -Compress
& $ba --session $session script site/scene/pine-review.mjs --root . --params $views --timeout_ms 300000
$light = @{path="$PWD/node_modules/snow-light.png"; samples=22} | ConvertTo-Json -Compress
& $ba --session $session script site/scene/snow-light.mjs --root . --params $light
& $ba --session $session session.shutdown
```

Keep candidate files outside the deployed site. After reviewing, copy the
candidate blend to `scene/winter.blend` and run
`node site/scene/pack.mjs node_modules/tiga-candidate.glb` before building the site.
Then run `node site/scene/squeeze.mjs`: it writes the smaller copies the page loads, in
`src/assets/`, from the model and the two PNGs in `public/`. A test compares them.
Packing writes `public/winter.glb` with the original alpha channel and masked
materials. Baku exports the emission texture as opaque. To regenerate the
texture itself use `node site/scene/needles.mjs`. Passing `spruce` refreshes
the packed image. Update both forest meshes when the atlas dimensions change.
After changing `alpine.mjs`, regenerate `alpine.png` and refresh `Summits`
with the same parameters. Packing reads both PNGs from `scene/`.
For a cabin revision, set `only = @("Chalet", "Firelight")` to keep the
trees, terrain and mountains intact.
After moving the lights or shadow casters, refresh `public/snow-light.png`
with the overhead pass. Its 12 metre square covers X from −2 to 10 and Z
from −1 to 11 in glTF space. The study scripts restore the Landing camera.

## Browser checks

Use the Snow, Aurora and Lights buttons and move the pointer. Pause should
freeze both weather layers and camera movement. Check that nearby flakes
move against the camera and fade before reaching the title or buttons.
Try both a short phone and a wide desktop. Scroll to the brightness control
and check the glass, snow and lamps at zero and at full intensity. Repeat with
reduced motion enabled.

Delay the GLB request and compare the roof and lamp positions with the first
live frame on both layouts. While moving the mouse or scrolling, check that
the canvas pixel dimensions stay constant at a fixed viewport and DPR.

The site selects WebGL 2 for AMD GCN 5 adapters because the local driver reset
on its first WebGPU submission. See the repository's troubleshooting guide.
Other devices use Tiga's WebGPU-first Canvas with WebGL 2 fallback. The compute
demo requires WebGPU. The pointer migration guide replays a deterministic
stroke rather than measuring the reader's mouse.
