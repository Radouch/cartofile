<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import type { MapProjection } from '../types'
import { useLocalization } from '../localization/locale'
import MapControlIcon from './MapControlIcon.vue'

const props = defineProps<{
  status: 'loading' | 'ready' | 'fatal'
  target?: HTMLElement
  homeEnabled?: boolean
  toolsDisabled?: boolean
  projectionSwitcher: boolean
  projection: MapProjection
  swipeEnabled?: boolean
  swipeActive?: boolean
  swipePanelOpen?: boolean
  swipePanelId?: string
  swipeAllowLayerSelection?: boolean
}>()

const emit = defineEmits<{
  home: []
  'zoom-in': []
  'zoom-out': []
  'update:projection': [projection: MapProjection]
  'toggle-swipe': []
}>()

const localization = useLocalization()
const swipeButton = ref<HTMLButtonElement>()

const fullscreen = ref(false)
const fullscreenError = ref(false)
const fullscreenLabel = computed(() => localization.value.translate(
  fullscreen.value ? 'navigation.exitFullscreen' : 'navigation.fullscreen',
))
const canFullscreen = computed(() => props.target?.ownerDocument.fullscreenEnabled &&
  typeof props.target.requestFullscreen === 'function')

watch(() => props.target, (element, _, cleanup) => {
  if (!element) return
  const doc = element.ownerDocument
  function sync() {
    // Inside a shadow tree document.fullscreenElement is the host.
    const root = element?.getRootNode() as Document | ShadowRoot
    fullscreen.value = root.fullscreenElement === element
    fullscreenError.value = false
  }
  sync()
  doc.addEventListener('fullscreenchange', sync)
  cleanup(() => doc.removeEventListener('fullscreenchange', sync))
}, { immediate: true })

async function toggleFullscreen() {
  const element = props.target
  if (!element) return
  fullscreenError.value = false
  try {
    if (fullscreen.value) await element.ownerDocument.exitFullscreen()
    else await element.requestFullscreen()
  } catch {
    fullscreenError.value = true
  }
}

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
    <button
      v-if="homeEnabled"
      type="button"
      :aria-label="localization.translate('navigation.home')"
      :title="localization.translate('navigation.home')"
      :disabled="status !== 'ready'"
      @click="emit('home')"
    >
      <MapControlIcon name="home" />
    </button>
    <button
      v-if="canFullscreen"
      type="button"
      :aria-label="fullscreenLabel"
      :title="fullscreenLabel"
      @click="toggleFullscreen"
    >
      <MapControlIcon :name="fullscreen ? 'shrink' : 'expand'" />
    </button>
  </div>
  <p v-if="fullscreenError" role="status" class="map-presentation__warning">
    {{ localization.translate('navigation.fullscreenError') }}
  </p>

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
        :disabled="status !== 'ready' || toolsDisabled"
        @click="emit('update:projection', 'mercator')"
      >
        2D
      </button>
      <button
        type="button"
        :aria-label="localization.translate('navigation.globe')"
        :aria-pressed="projection === 'globe'"
        :disabled="status !== 'ready' || toolsDisabled"
        @click="emit('update:projection', 'globe')"
      >
        3D
      </button>
    </div>

    <button
      v-if="swipeEnabled"
      ref="swipeButton"
      type="button"
      class="map-swipe-toggle map-tool-toggle"
      :title="localization.translate('swipe.button')"
      :class="{ 'is-active': swipeActive }"
      data-map-swipe-toggle
      :aria-expanded="swipeAllowLayerSelection ? Boolean(swipePanelOpen) : undefined"
      :aria-controls="swipeAllowLayerSelection ? swipePanelId : undefined"
      :aria-pressed="swipeAllowLayerSelection ? undefined : Boolean(swipeActive)"
      :disabled="status !== 'ready' || toolsDisabled"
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
