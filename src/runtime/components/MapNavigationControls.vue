<script setup lang="ts">
import { ref } from 'vue'

import type { MapProjection } from '../types'
import { useLocalization } from '../localization/locale'
import MapControlIcon from './MapControlIcon.vue'

const props = defineProps<{
  status: 'loading' | 'ready' | 'fatal'
  projectionSwitcher: boolean
  projection: MapProjection
  swipeEnabled?: boolean
  swipeActive?: boolean
  swipePanelOpen?: boolean
  swipePanelId?: string
  swipeAllowLayerSelection?: boolean
}>()

const emit = defineEmits<{
  'zoom-in': []
  'zoom-out': []
  'update:projection': [projection: MapProjection]
  'toggle-swipe': []
}>()

const localization = useLocalization()
const swipeButton = ref<HTMLButtonElement>()

defineExpose({
  focusSwipeButton() {
    swipeButton.value?.focus()
  },
})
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
      <MapControlIcon name="plus" />
    </button>
    <button
      type="button"
      :aria-label="localization.translate('navigation.zoomOut')"
      :title="localization.translate('navigation.zoomOut')"
      :disabled="status !== 'ready'"
      @click="emit('zoom-out')"
    >
      <MapControlIcon name="minus" />
    </button>
  </div>

  <div v-if="projectionSwitcher || swipeEnabled || $slots.default" class="map-presentation__bottom-left">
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

    <button
      v-if="swipeEnabled"
      ref="swipeButton"
      type="button"
      class="map-swipe-toggle"
      :class="{ 'is-active': swipeActive }"
      data-map-swipe-toggle
      :aria-expanded="swipeAllowLayerSelection ? Boolean(swipePanelOpen) : undefined"
      :aria-controls="swipeAllowLayerSelection ? swipePanelId : undefined"
      :aria-pressed="swipeAllowLayerSelection ? undefined : Boolean(swipeActive)"
      :disabled="status !== 'ready'"
      @click="emit('toggle-swipe')"
    >
      <svg class="map-swipe-toggle__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        <rect x="2.5" y="3.5" width="6.5" height="13" rx="1" />
        <rect x="11" y="3.5" width="6.5" height="13" rx="1" fill="none" stroke="currentColor" stroke-width="1.6" />
        <path d="M10 1.5v17" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
      </svg>
      <span>{{ localization.translate('swipe.button') }}</span>
    </button>
    <slot />
  </div>
</template>
