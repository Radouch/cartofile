<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import type {
  MapStateStoreV2,
  ResolvedMapCompositionV2,
} from '../configuration/resolveMapState'
import { useLocalization } from '../localization/locale'
import type { ResolvedFeatureLayerV2, ResolvedMapLayerV2 } from '../types'

const props = defineProps<{
  id: string
  layers: readonly ResolvedMapLayerV2[]
  featureLayers: readonly ResolvedFeatureLayerV2[]
  composition: ResolvedMapCompositionV2
  stateStore: MapStateStoreV2
  leftLabel: string
  rightLabel: string
  disabled?: boolean
}>()

const emit = defineEmits<{
  collapse: []
  'turn-off': []
}>()

const localization = useLocalization()
const activeSide = ref<'left' | 'right'>('right')
const closeButton = ref<HTMLButtonElement>()

const basemaps = computed(() => props.layers.filter((layer) => layer.role === 'base'))
const overlayLayers = computed(() => {
  const layersById = new Map(
    props.layers
      .filter((layer) => layer.role === 'overlay')
      .map((layer) => [layer.id, layer]),
  )
  return props.composition.mapState.overlayOrder
    .map((layerId) => layersById.get(layerId))
    .filter((layer): layer is ResolvedMapLayerV2 => layer !== undefined)
    .reverse()
})
const orderedFeatureLayers = computed(() => {
  const layersById = new Map(props.featureLayers.map((layer) => [layer.id, layer]))
  return props.composition.mapState.featureOrder
    .map((layerId) => layersById.get(layerId))
    .filter((layer): layer is ResolvedFeatureLayerV2 => layer !== undefined)
    .reverse()
})

const activeBaseId = computed(() =>
  activeSide.value === 'left'
    ? props.composition.mapState.baseId
    : props.composition.mapState.swipe?.rightBaseId ?? props.composition.mapState.baseId,
)

const activeOverlayIds = computed(() =>
  activeSide.value === 'left'
    ? props.composition.mapState.overlayIds
    : props.composition.mapState.swipe?.rightOverlayIds ?? [],
)

const activeFeatureIds = computed(() =>
  activeSide.value === 'left'
    ? props.composition.mapState.featureIds
    : props.composition.mapState.swipe?.rightFeatureIds ?? [],
)

const leftTabId = computed(() => `${props.id}-tab-left`)
const rightTabId = computed(() => `${props.id}-tab-right`)
const activeTabId = computed(() => (activeSide.value === 'left' ? leftTabId.value : rightTabId.value))

function selectBase(layerId: string): void {
  if (props.disabled) return
  if (activeSide.value === 'left') {
    props.stateStore.setBase(layerId)
  } else {
    props.stateStore.setSwipeRightBase(layerId)
  }
}

function toggleOverlay(layerId: string, event: Event): void {
  if (props.disabled || !(event.target instanceof HTMLInputElement)) return
  if (activeSide.value === 'left') {
    props.stateStore.setOverlayVisible(layerId, event.target.checked)
  } else {
    props.stateStore.setSwipeRightOverlayVisible(layerId, event.target.checked)
  }
}

function toggleFeature(layerId: string, event: Event): void {
  if (props.disabled || !(event.target instanceof HTMLInputElement)) return
  if (activeSide.value === 'left') {
    props.stateStore.setFeatureVisible(layerId, event.target.checked)
  } else {
    props.stateStore.setSwipeRightFeatureVisible(layerId, event.target.checked)
  }
}

function onTabKeyDown(event: KeyboardEvent): void {
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    activeSide.value = activeSide.value === 'left' ? 'right' : 'left'
    event.preventDefault()
  }
}

onMounted(() => {
  closeButton.value?.focus()
})
</script>

<template>
  <section
    :id="id"
    class="map-swipe-panel"
    role="region"
    :aria-label="localization.translate('swipe.panelLabel')"
    @keydown.esc.stop="emit('collapse')"
  >
    <div class="map-swipe-panel__header">
      <h2 class="map-swipe-panel__title">{{ localization.translate('swipe.open') }}</h2>
      <div class="map-swipe-panel__actions">
        <button
          type="button"
          class="map-swipe-panel__turn-off"
          data-map-swipe-turn-off
          :aria-label="localization.translate('swipe.turnOffLabel')"
          :disabled="disabled"
          @click="emit('turn-off')"
        >
          {{ localization.translate('swipe.turnOff') }}
        </button>
        <button
          ref="closeButton"
          type="button"
          class="map-swipe-panel__close"
          data-map-swipe-hide
          :aria-label="localization.translate('swipe.hidePanel')"
          @click="emit('collapse')"
        >
          <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
            <path d="m5 5 10 10M15 5 5 15" />
          </svg>
        </button>
      </div>
    </div>

    <div
      class="map-swipe-panel__tabs"
      role="tablist"
      :aria-label="localization.translate('swipe.sidesLabel')"
      @keydown="onTabKeyDown"
    >
      <button
        :id="leftTabId"
        type="button"
        role="tab"
        class="map-swipe-panel__tab"
        data-map-swipe-tab="left"
        :aria-selected="activeSide === 'left'"
        :tabindex="activeSide === 'left' ? 0 : -1"
        @click="activeSide = 'left'"
      >
        {{ leftLabel }}
      </button>
      <button
        :id="rightTabId"
        type="button"
        role="tab"
        class="map-swipe-panel__tab"
        data-map-swipe-tab="right"
        :aria-selected="activeSide === 'right'"
        :tabindex="activeSide === 'right' ? 0 : -1"
        @click="activeSide = 'right'"
      >
        {{ rightLabel }}
      </button>
    </div>

    <div
      class="map-swipe-panel__body"
      role="tabpanel"
      :aria-labelledby="activeTabId"
    >
      <div class="map-swipe-panel__section">
        <h3 class="map-swipe-panel__section-title">{{ localization.translate('swipe.basemaps') }}</h3>
        <div class="map-swipe-panel__choices" role="group" :aria-label="localization.translate('swipe.basemaps')">
          <button
            v-for="layer in basemaps"
            :key="layer.id"
            type="button"
            class="map-control__choice"
            :data-map-swipe-base-id="layer.id"
            :aria-pressed="activeBaseId === layer.id"
            :disabled="disabled"
            @click="selectBase(layer.id)"
          >
            {{ layer.title }}
          </button>
        </div>
      </div>

      <div class="map-swipe-panel__section">
        <h3 class="map-swipe-panel__section-title">{{ localization.translate('swipe.overlays') }}</h3>
        <div
          v-if="overlayLayers.length > 0"
          class="map-swipe-panel__list"
          role="group"
          :aria-label="localization.translate('swipe.overlays')"
        >
          <label
            v-for="layer in overlayLayers"
            :key="layer.id"
            class="map-control__check"
          >
            <input
              type="checkbox"
              :data-map-swipe-overlay-id="layer.id"
              :checked="activeOverlayIds.includes(layer.id)"
              :disabled="disabled"
              @change="toggleOverlay(layer.id, $event)"
            />
            <span>{{ layer.title }}</span>
          </label>
        </div>
        <p v-else class="map-control__empty">
          {{ localization.translate('swipe.noOverlays') }}
        </p>
      </div>

      <div v-if="orderedFeatureLayers.length > 0" class="map-swipe-panel__section">
        <h3 class="map-swipe-panel__section-title">{{ localization.translate('swipe.features') }}</h3>
        <div
          class="map-swipe-panel__list"
          role="group"
          :aria-label="localization.translate('swipe.features')"
        >
          <label
            v-for="layer in orderedFeatureLayers"
            :key="layer.id"
            class="map-control__check"
          >
            <input
              type="checkbox"
              :data-map-swipe-feature-id="layer.id"
              :checked="activeFeatureIds.includes(layer.id)"
              :disabled="disabled"
              @change="toggleFeature(layer.id, $event)"
            />
            <span>{{ layer.title }}</span>
          </label>
        </div>
      </div>
    </div>
  </section>
</template>
