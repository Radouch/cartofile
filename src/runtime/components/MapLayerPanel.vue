<script setup lang="ts">
import { nextTick, ref, useId } from 'vue'

import type {
  MapStateStoreV2,
  ResolvedMapCompositionV2,
} from '../configuration/resolveMapState'
import { useLocalization } from '../localization/locale'
import type { ResolvedFeatureLayerV2, ResolvedMapLayerV2 } from '../types'
import BasemapGallery from './BasemapGallery.vue'
import FeatureLayerList from './FeatureLayerList.vue'
import OverlayLayerList from './OverlayLayerList.vue'

defineProps<{
  layers: readonly ResolvedMapLayerV2[]
  featureLayers: readonly ResolvedFeatureLayerV2[]
  composition: ResolvedMapCompositionV2
  stateStore: MapStateStoreV2
  disabled: boolean
}>()

const localization = useLocalization()
const instanceId = useId().replace(/[^A-Za-z0-9_-]/g, '')
const panelId = `map-layer-panel-${instanceId}`
// Sections sharing one name form an exclusive accordion: opening one closes the others.
const sectionGroup = `map-layer-sections-${instanceId}`

const sheetOpen = ref(false)
const toggleButton = ref<HTMLButtonElement>()
const closeButton = ref<HTMLButtonElement>()

function openSheet(): void {
  sheetOpen.value = true
  void nextTick(() => closeButton.value?.focus())
}

function closeSheet(): void {
  if (!sheetOpen.value) return
  sheetOpen.value = false
  void nextTick(() => toggleButton.value?.focus())
}
</script>

<template>
  <button
    ref="toggleButton"
    type="button"
    class="map-layer-toggle"
    :aria-expanded="sheetOpen"
    :aria-controls="panelId"
    @click="sheetOpen ? closeSheet() : openSheet()"
  >
    <svg class="map-layer-toggle__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M10 2.5 18 7l-8 4.5L2 7z" />
      <path d="m3.6 10.4 6.4 3.6 6.4-3.6L18 11.3l-8 4.5-8-4.5z" />
    </svg>
    <span>{{ localization.translate('layers.open') }}</span>
  </button>

  <div
    :id="panelId"
    class="map-presentation__controls"
    :class="{ 'is-sheet-open': sheetOpen }"
    role="group"
    :aria-label="localization.translate('map.layerControls')"
    @keydown.esc.stop="closeSheet"
  >
    <div class="map-layer-sheet__header">
      <span class="map-layer-sheet__title">{{ localization.translate('layers.open') }}</span>
      <button
        ref="closeButton"
        type="button"
        class="map-layer-sheet__close"
        :aria-label="localization.translate('layers.close')"
        @click="closeSheet"
      >
        <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
          <path d="m5 5 10 10M15 5 5 15" />
        </svg>
      </button>
    </div>
    <BasemapGallery
      :name="sectionGroup"
      :layers="layers"
      :composition="composition"
      :state-store="stateStore"
      :disabled="disabled"
    />
    <OverlayLayerList
      :name="sectionGroup"
      :layers="layers"
      :composition="composition"
      :state-store="stateStore"
      :disabled="disabled"
    />
    <FeatureLayerList
      :name="sectionGroup"
      :feature-layers="featureLayers"
      :composition="composition"
      :state-store="stateStore"
      :disabled="disabled"
    />
  </div>
</template>
