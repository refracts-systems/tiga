# GPU adapter (manual)

Real adapters (discrete / integrated), not only Dawn or lavapipe.

```sh
pnpm -C benchmarks/browser dev:gpu
```

Open the page, wait for the 120-frame readout (adapter name + ms/frame). Add a row to
`benchmarks/results/SUMMARY.md` under GPU with machine, adapter, and ms/frame.
