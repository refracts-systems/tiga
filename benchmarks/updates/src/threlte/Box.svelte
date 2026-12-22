<script>
  import { T } from "@threlte/core"

  let { item } = $props()
</script>

<T.Mesh position.x={item.x} position.y={item.y}>
  <T.BoxGeometry />
  <T.MeshBasicMaterial color="#56ccf2" />
</T.Mesh>
