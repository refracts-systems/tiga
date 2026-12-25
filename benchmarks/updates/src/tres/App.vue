<script setup>
import { TresCanvas } from "@tresjs/core"
import { reactive } from "vue"
import { emptyRenderer } from "../harness.js"
import Box from "./Box.vue"
import LocalBox from "./LocalBox.vue"
import UniformBox from "./UniformBox.vue"

const { first, shape, setters } = defineProps(["first", "shape", "setters"])
const items = reactive(first.map((item) => ({ ...item })))
const renderer = ({ canvas }) => emptyRenderer(canvas.value)
defineExpose({ items })
</script>

<template>
  <TresCanvas :renderer="renderer" render-mode="on-demand">
    <TresPerspectiveCamera />
    <template v-if="shape === 'local'">
      <LocalBox
        v-for="(item, i) in first"
        :key="i"
        :i="i"
        :x="item.x"
        :y="item.y"
        :setters="setters"
      />
    </template>
    <template v-else-if="shape === 'uniform'">
      <UniformBox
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
