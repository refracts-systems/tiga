<script>
  import { T, useThrelte } from "@threlte/core"
  import { uniform } from "three/tsl"
  import { MeshBasicNodeMaterial } from "three/webgpu"

  let { x, y, setters, i } = $props()
  const { invalidate } = useThrelte()
  const node = uniform(0)
  let level = $state(0)
  // svelte-ignore state_referenced_locally
  setters[i] = (next) => {
    level = next
  }
  $effect(() => {
    node.value = level
    invalidate()
  })
</script>

<T.Mesh position.x={x} position.y={y}>
  <T.BoxGeometry />
  <T is={MeshBasicNodeMaterial} colorNode={node} />
</T.Mesh>
