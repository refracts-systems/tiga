# Touch vs mouse (manual)

```sh
pnpm -C benchmarks/browser dev:touch
```

On a phone or touch laptop, tap boxes; on desktop, click. Confirm `pointerType` is
`touch` vs `mouse` in the HUD log. Note missed taps / latency qualitatively in
`benchmarks/results/SUMMARY.md`.
