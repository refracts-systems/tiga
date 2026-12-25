<script>
  import { Canvas } from "@threlte/core"
  import { emptyRenderer } from "../harness.js"
  import Box from "./Box.svelte"
  import LocalBox from "./LocalBox.svelte"
  import UniformBox from "./UniformBox.svelte"

  let { first, shape, setters } = $props()
  // svelte-ignore state_referenced_locally
  let items = $state(first)

  export function one(i, x) {
    items[i].x = x
  }
  export function all(x) {
    for (const item of items) item.x = x
  }
</script>

<Canvas createRenderer={emptyRenderer} renderMode="on-demand">
  {#each items as item, i (i)}
    {#if shape === "local"}
      <LocalBox x={first[i].x} y={first[i].y} {setters} {i} />
    {:else if shape === "uniform"}
      <UniformBox x={first[i].x} y={first[i].y} {setters} {i} />
    {:else}
      <Box {item} />
    {/if}
  {/each}
</Canvas>
