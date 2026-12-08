# Tiga vs R3F (same scene)

Steady-state protocol: **warm-up 120**, then **600** rAF samples; report **p50 / p95 / p99**.
Default N=5000. Canvas: `dpr=1`, `antialias=false`, `flat`, high-performance preference.

```sh
pnpm install   # from repo root
pnpm -C benchmarks/r3f dev:tiga   # http://localhost:5180/tiga.html?n=10000
pnpm -C benchmarks/r3f dev:r3f    # http://localhost:5181/r3f.html?n=10000
```

Each page downloads a JSON row (`p50`…`max`) after the run. Paste into
`benchmarks/results/` / `SUMMARY.md`. Tiga uses WebGPU; R3F uses WebGL by default.
