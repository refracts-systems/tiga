<script setup>
import { ref } from "vue"

const props = defineProps(["i", "x", "y", "setters"])
const current = ref(props.x)
props.setters[props.i] = (x) => {
  current.value = x
}
</script>

<template>
  <TresMesh :position-x="current" :position-y="y">
    <TresBoxGeometry />
    <TresMeshBasicMaterial color="#56ccf2" />
  </TresMesh>
</template>
