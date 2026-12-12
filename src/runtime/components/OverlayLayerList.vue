<script setup lang="ts">
import { computed, ref } from 'vue'

import type {
  MapStateStoreV2,
  ResolvedMapCompositionV2,
} from '../configuration/resolveMapState'
import { useLocalization } from '../localization/locale'
import MapControlIcon from './MapControlIcon.vue'
import { supportsLayerOpacity, type ResolvedMapLayerV2 } from '../types'

const props = withDefaults(defineProps<{
  layers: readonly ResolvedMapLayerV2[]
  composition: ResolvedMapCompositionV2
  stateStore: MapStateStoreV2
  disabled?: boolean
  allowReorder?: boolean
}>(), { allowReorder: true })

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
const localization = useLocalization()
const reorderMode = ref(false)
const canReorder = computed(() => props.allowReorder && overlayLayers.value.length > 1)
const visibleCount = computed(() => overlayLayers.value.filter((layer) => isVisible(layer.id)).length)

function isVisible(layerId: string): boolean {
  return props.composition.mapState.overlayIds.includes(layerId)
}

function setVisibility(layerId: string, event: Event): void {
  if (props.disabled || !(event.target instanceof HTMLInputElement)) return
  props.stateStore.setOverlayVisible(layerId, event.target.checked)
}

function effectiveOpacity(layer: ResolvedMapLayerV2): number {
  if (!supportsLayerOpacity(layer)) return 1
  return props.composition.effectiveOpacityByLayerId[layer.id] ?? layer.rendering?.opacity ?? 1
}

function opacityPercent(layer: ResolvedMapLayerV2): string {
  return localization.value.formatPercent(effectiveOpacity(layer))
}

function setOpacity(layerId: string, event: Event): void {
  if (props.disabled || !(event.target instanceof HTMLInputElement)) return
  props.stateStore.setOverlayOpacity(layerId, Number(event.target.value))
}

function moveOverlay(layerId: string, direction: 'up' | 'down'): void {
  if (props.disabled || !props.allowReorder) return
  props.stateStore.moveOverlay(layerId, direction)
}
</script>

<template>
  <details class="map-control map-control--overlays">
    <summary class="map-control__summary">
      <MapControlIcon name="layers" />
      <span>
        {{ localization.translate('overlay.summary') }}
        <small class="map-control__summary-context">
          {{ localization.translate('layers.activeCount', { count: visibleCount, total: overlayLayers.length }) }}
        </small>
      </span>
      <MapControlIcon name="chevron" class="map-control__chevron" />
    </summary>
    <div
      class="map-control__body map-control__body--layers"
      role="group"
      :aria-label="localization.translate('overlay.controls')"
    >
      <div v-if="canReorder" class="map-control__modes">
        <button
          type="button"
          class="map-control__icon-button map-control__mode"
          data-map-overlay-reorder
          :aria-pressed="reorderMode"
          :disabled="disabled"
          @click="reorderMode = !reorderMode"
        >
          {{ localization.translate('layers.reorder') }}
        </button>
      </div>
      <p v-if="canReorder && reorderMode" class="map-control__hint">
        {{ localization.translate('overlay.orderHint') }}
      </p>
      <div
        v-for="(layer, index) in overlayLayers"
        :key="layer.id"
        class="map-control__layer"
        :data-map-overlay-row="layer.id"
      >
        <div class="map-control__layer-heading">
          <label class="map-control__check map-control__layer-visibility">
            <input
              type="checkbox"
              :data-map-overlay-id="layer.id"
              :checked="isVisible(layer.id)"
              :disabled="disabled"
              @change="setVisibility(layer.id, $event)"
            />
            <span>{{ layer.title }}</span>
          </label>
          <div v-if="canReorder && reorderMode" class="map-control__layer-order">
            <button
              type="button"
              class="map-control__icon-button"
              :data-map-overlay-move-up="layer.id"
              :aria-label="localization.translate('overlay.moveUp', { title: layer.title })"
              :title="localization.translate('overlay.up')"
              :disabled="disabled || index === 0"
              @click="moveOverlay(layer.id, 'up')"
            >
              <MapControlIcon name="up" />
            </button>
            <button
              type="button"
              class="map-control__icon-button"
              :data-map-overlay-move-down="layer.id"
              :aria-label="localization.translate('overlay.moveDown', { title: layer.title })"
              :title="localization.translate('overlay.down')"
              :disabled="disabled || index === overlayLayers.length - 1"
              @click="moveOverlay(layer.id, 'down')"
            >
              <MapControlIcon name="down" />
            </button>
          </div>
        </div>
        <label v-if="supportsLayerOpacity(layer)" class="map-control__opacity">
          <span>{{ localization.translate('overlay.opacity') }}</span>
          <output :for="`map-overlay-opacity-${layer.id}`">{{ opacityPercent(layer) }}</output>
          <input
            :id="`map-overlay-opacity-${layer.id}`"
            type="range"
            min="0"
            max="1"
            step="0.01"
            :data-map-overlay-opacity-id="layer.id"
            :aria-label="localization.translate('overlay.opacityFor', { title: layer.title })"
            :aria-valuetext="opacityPercent(layer)"
            :value="effectiveOpacity(layer)"
            :disabled="disabled"
            @input="setOpacity(layer.id, $event)"
          />
        </label>
        <p v-else class="map-control__unsupported">
          {{ localization.translate('overlay.opacityUnavailable') }}
        </p>
      </div>
      <p v-if="overlayLayers.length === 0" class="map-control__empty">
        {{ localization.translate('overlay.empty') }}
      </p>
    </div>
  </details>
</template>
