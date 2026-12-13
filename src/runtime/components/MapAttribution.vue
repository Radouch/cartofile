<script setup lang="ts">
import { version } from '../../../package.json'

/** The project's own home, credited before the providers of the displayed layers. */
const projectUrl = 'https://github.com/Radouch/cartofile'

defineProps<{
  attributions: readonly string[]
  label: string
}>()
</script>

<template>
  <p class="map-presentation__attribution" :aria-label="label">
    <a :href="projectUrl" target="_blank" rel="noopener noreferrer">CartoFile {{ version }}</a>
    <template v-for="attribution in attributions" :key="attribution">{{ ' · ' + attribution }}</template>
  </p>
</template>
