# Tiga vs R3F (same scene)

Steady-state protocol: **warm-up 120**, then **600** rAF samples; report **p50 / p95 / p99**.
Default N=5000. Canvas: `dpr=1`, `antialias=false`, `flat`, high-performance preference.

```sh
pnpm install   # from repo root
pnpm -C benchmarks/r3f dev:tiga   # http://localhost:5180/tiga.html?n=10000
pnpm -C benchmarks/r3f dev:r3f    # http://localhost:5181/r3f.html?n=10000
```

Each page downloads a JSON row (`p50`…`max`) after the run. Paste into
`benchmarks/results/` / `SUMMARY.md`.

## Same backend

Tiga always runs on WebGPU. R3F runs on WebGL unless the URL has `backend=webgpu`, which builds
three's `WebGPURenderer` through R3F's async `gl` factory:

```sh
pnpm -C benchmarks/r3f preview:tiga   # http://localhost:5190/tiga.html?n=5000
pnpm -C benchmarks/r3f preview:r3f    # http://localhost:5191/r3f.html?n=5000&backend=webgpu
```

`preview:*` builds for production first: `dev:*` runs React and Solid in development mode,
which adds checks to every frame on both sides. Compare preview runs with preview runs.
Run one page at a time, with the other tabs closed, the window the same size and the laptop
on power.
