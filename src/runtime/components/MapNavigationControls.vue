<script setup lang="ts">
import type { MapProjection } from '../types'
import { useLocalization } from '../localization/locale'

const props = defineProps<{
  status: 'loading' | 'ready' | 'fatal'
  projectionSwitcher: boolean
  projection: MapProjection
}>()

const emit = defineEmits<{
  'zoom-in': []
  'zoom-out': []
  'update:projection': [projection: MapProjection]
}>()

const localization = useLocalization()
</script>

<template>
  <div class="map-presentation__zoom" :aria-label="localization.translate('navigation.zoomControls')">
    <button
      type="button"
      :aria-label="localization.translate('navigation.zoomIn')"
      :title="localization.translate('navigation.zoomIn')"
      :disabled="status !== 'ready'"
      @click="emit('zoom-in')"
    >
      +
    </button>
    <button
      type="button"
      :aria-label="localization.translate('navigation.zoomOut')"
      :title="localization.translate('navigation.zoomOut')"
      :disabled="status !== 'ready'"
      @click="emit('zoom-out')"
    >
      -
    </button>
  </div>

  <div
    v-if="projectionSwitcher"
    class="map-presentation__projection"
    role="group"
    :aria-label="localization.translate('navigation.projection')"
  >
    <button
      type="button"
      :aria-label="localization.translate('navigation.mercator')"
      :aria-pressed="projection === 'mercator'"
      :disabled="status !== 'ready'"
      @click="emit('update:projection', 'mercator')"
    >
      2D
    </button>
    <button
      type="button"
      :aria-label="localization.translate('navigation.globe')"
      :aria-pressed="projection === 'globe'"
      :disabled="status !== 'ready'"
      @click="emit('update:projection', 'globe')"
    >
      3D
    </button>
  </div>
</template>
