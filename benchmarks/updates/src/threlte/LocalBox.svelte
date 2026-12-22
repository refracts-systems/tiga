<script>
  import { T } from "@threlte/core"

  let { x: first, y, setters, i } = $props()
  // svelte-ignore state_referenced_locally
  let x = $state(first)
  // svelte-ignore state_referenced_locally
  setters[i] = (next) => {
    x = next
  }
</script>

<T.Mesh position.x={x} position.y={y}>
  <T.BoxGeometry />
  <T.MeshBasicMaterial color="#56ccf2" />
</T.Mesh>
