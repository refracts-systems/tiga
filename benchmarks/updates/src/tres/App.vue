<script setup>
import { TresCanvas } from "@tresjs/core"
import { reactive } from "vue"
import { emptyRenderer } from "../harness.js"
import Box from "./Box.vue"
import LocalBox from "./LocalBox.vue"

const { first, local, setters } = defineProps(["first", "local", "setters"])
const items = reactive(first.map((item) => ({ ...item })))
const renderer = ({ canvas }) => emptyRenderer(canvas.value)
defineExpose({ items })
</script>

<template>
  <TresCanvas :renderer="renderer" render-mode="on-demand">
    <TresPerspectiveCamera />
    <template v-if="local">
      <LocalBox
        v-for="(item, i) in first"
        :key="i"
        :i="i"
        :x="item.x"
        :y="item.y"
        :setters="setters"
      />
    </template>
    <template v-else>
      <Box v-for="(item, i) in items" :key="i" :item="item" />
    </template>
  </TresCanvas>
</template>
