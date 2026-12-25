<script setup>
import { extend, useTres } from "@tresjs/core"
import { uniform } from "three/tsl"
import { MeshBasicNodeMaterial } from "three/webgpu"
import { ref, watch } from "vue"

extend({ MeshBasicNodeMaterial })
const props = defineProps(["i", "x", "y", "setters"])
const { invalidate } = useTres()
const node = uniform(0)
const level = ref(0)
props.setters[props.i] = (x) => {
  level.value = x
}
watch(level, (x) => {
  node.value = x
  invalidate()
})
</script>

<template>
  <TresMesh :position-x="x" :position-y="y">
    <TresBoxGeometry />
    <TresMeshBasicNodeMaterial :color-node="node" />
  </TresMesh>
</template>
