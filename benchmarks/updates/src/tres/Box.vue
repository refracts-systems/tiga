<script setup>
defineProps(["item"])
</script>

<template>
  <TresMesh :position-x="item.x" :position-y="item.y">
    <TresBoxGeometry />
    <TresMeshBasicMaterial color="#56ccf2" />
  </TresMesh>
</template>
