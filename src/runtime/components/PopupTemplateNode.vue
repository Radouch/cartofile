<script setup lang="ts">
import type { RenderedPopupNodeV2 } from '../featurePopup'

defineOptions({ name: 'PopupTemplateNode' })

defineProps<{
  node: RenderedPopupNodeV2
}>()
</script>

<template>
  <template v-if="node.type === 'text'">{{ node.text }}</template>
  <component
    :is="node.tag"
    v-else-if="node.type === 'element'"
    :class="node.className || null"
  >
    <PopupTemplateNode
      v-for="(child, index) in node.children"
      :key="`${child.type}-${index}`"
      :node="child"
    />
  </component>
  <a
    v-else-if="node.type === 'link'"
    :class="node.className || null"
    :href="node.href"
    target="_blank"
    rel="noopener noreferrer"
  >
    <PopupTemplateNode
      v-for="(child, index) in node.children"
      :key="`${child.type}-${index}`"
      :node="child"
    />
  </a>
  <img
    v-else
    :class="node.className || null"
    :src="node.src"
    :alt="node.alt"
  />
</template>
