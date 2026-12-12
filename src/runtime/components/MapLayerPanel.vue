<script setup lang="ts">
import { nextTick, ref, useId } from 'vue'

import type {
  MapStateStoreV2,
  ResolvedMapCompositionV2,
} from '../configuration/resolveMapState'
import { useLocalization } from '../localization/locale'
import MapControlIcon from './MapControlIcon.vue'
import type { ResolvedFeatureLayerV2, ResolvedMapLayerV2 } from '../types'
import BasemapGallery from './BasemapGallery.vue'
import FeatureLayerList from './FeatureLayerList.vue'
import OverlayLayerList from './OverlayLayerList.vue'

withDefaults(defineProps<{
  layers: readonly ResolvedMapLayerV2[]
  featureLayers: readonly ResolvedFeatureLayerV2[]
  composition: ResolvedMapCompositionV2
  stateStore: MapStateStoreV2
  disabled: boolean
  allowReorder?: boolean
  canReset?: boolean
}>(), { allowReorder: true })

const emit = defineEmits<{ 'reset-map': [] }>()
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
    <MapControlIcon name="layers" />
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
      <MapControlIcon name="layers" />
      <h2 class="map-layer-sheet__title">{{ localization.translate('layers.open') }}</h2>
      <button
        ref="closeButton"
        type="button"
        class="map-layer-sheet__close"
        :aria-label="localization.translate('layers.close')"
        @click="closeSheet"
      >
        <MapControlIcon name="close" />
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
      :allow-reorder="allowReorder"
      :layers="layers"
      :composition="composition"
      :state-store="stateStore"
      :disabled="disabled"
    />
    <FeatureLayerList
      :name="sectionGroup"
      :allow-reorder="allowReorder"
      :feature-layers="featureLayers"
      :composition="composition"
      :state-store="stateStore"
      :disabled="disabled"
    />
    <button
      v-if="canReset"
      type="button"
      class="map-control__icon-button map-control__mode map-layer-reset"
      :disabled="disabled"
      @click="emit('reset-map')"
    >
      {{ localization.translate('navigation.resetMap') }}
    </button>
  </div>
</template>
