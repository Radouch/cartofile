<script setup lang="ts">
import { computed, ref } from 'vue'
import type { CSSProperties } from 'vue'

import type { MapStateStoreV2, ResolvedMapCompositionV2 } from '../configuration/resolveMapState'
import { useLocalization } from '../localization/locale'
import MapControlIcon from './MapControlIcon.vue'
import type { FeatureStyleV1, ResolvedFeatureLayerV2 } from '../types'

const props = withDefaults(defineProps<{
  featureLayers: readonly ResolvedFeatureLayerV2[]
  composition: ResolvedMapCompositionV2
  stateStore: MapStateStoreV2
  disabled?: boolean
  allowReorder?: boolean
}>(), { allowReorder: true })

const localization = useLocalization()
const mode = ref<'layers' | 'legend' | 'reorder'>('layers')
const legendOnly = computed(() => mode.value === 'legend')
const reorderMode = computed(() => mode.value === 'reorder')
const canReorder = computed(() => props.allowReorder && orderedLayers.value.length > 1)
const orderedLayers = computed(() => {
  const layersById = new Map(props.featureLayers.map((layer) => [layer.id, layer]))
  return props.composition.mapState.featureOrder
    .map((layerId) => layersById.get(layerId))
    .filter((layer): layer is ResolvedFeatureLayerV2 => layer !== undefined)
    .reverse()
})

const hasLegend = computed(() => orderedLayers.value.some(layer => layer.legend.length > 0))
const visibleLayers = computed(() => orderedLayers.value.filter((layer) => isVisible(layer.id)))
const legendLayers = computed(() => visibleLayers.value.filter((layer) => layer.legend.length > 0))

function isVisible(layerId: string): boolean {
  return props.composition.mapState.featureIds.includes(layerId)
}

function setVisibility(layerId: string, event: Event): void {
  if (props.disabled || !(event.target instanceof HTMLInputElement)) return
  props.stateStore.setFeatureVisible(layerId, event.target.checked)
}

function moveFeature(layerId: string, direction: 'up' | 'down'): void {
  if (props.disabled || !props.allowReorder) return
  props.stateStore.moveFeature(layerId, direction)
}

function styleForRule(style: FeatureStyleV1): CSSProperties {
  switch (style.type) {
    case 'circle':
      return {
        backgroundColor: style.color,
        borderColor: style.strokeColor ?? 'transparent',
        borderWidth: `${style.strokeWidth ?? 0}px`,
        borderStyle: 'solid',
        borderRadius: '50%',
      }
    case 'icon':
      return {
        backgroundImage: `url("${style.image}")`,
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
        backgroundSize: 'contain',
      }
    case 'line':
      return {
        // Without a height the border is the whole sample, so the row centers the line itself.
        height: 0,
        borderTop: `${style.width}px ${style.dashArray ? 'dashed' : 'solid'} ${style.color}`,
      }
    case 'fill':
      return {
        backgroundColor: style.color,
        opacity: style.opacity ?? 1,
        border: style.outlineColor ? `2px solid ${style.outlineColor}` : undefined,
      }
  }
}

function ruleForEntry(layer: ResolvedFeatureLayerV2, ruleId: string): FeatureStyleV1 | undefined {
  return layer.styles.find((rule) => rule.id === ruleId)?.style
}
</script>

<template>
  <details class="map-control map-control--features">
    <summary class="map-control__summary">
      <MapControlIcon name="features" />
      <span>
        {{ localization.translate(hasLegend ? 'feature.layersAndLegend' : 'feature.summary') }}
        <small class="map-control__summary-context">
          {{ localization.translate('layers.activeCount', { count: visibleLayers.length, total: orderedLayers.length }) }}
        </small>
      </span>
      <MapControlIcon name="chevron" class="map-control__chevron" />
    </summary>
    <div
      class="map-control__body map-control__body--layers"
      role="group"
      :aria-label="localization.translate('feature.controls')"
    >
      <div v-if="hasLegend || canReorder" class="map-control__modes">
        <button
          type="button"
          class="map-control__icon-button map-control__mode"
          v-if="hasLegend"
          data-map-feature-legend
          :aria-pressed="legendOnly"
          @click="mode = legendOnly ? 'layers' : 'legend'"
        >
          {{ localization.translate('feature.legend') }}
        </button>
        <button
          v-if="canReorder"
          type="button"
          class="map-control__icon-button map-control__mode"
          data-map-feature-reorder
          :aria-pressed="reorderMode"
          :disabled="disabled"
          @click="mode = reorderMode ? 'layers' : 'reorder'"
        >
          {{ localization.translate('layers.reorder') }}
        </button>
      </div>
      <p v-if="canReorder && reorderMode" class="map-control__hint">
        {{ localization.translate('feature.orderHint') }}
      </p>
      <div
        v-for="(layer, index) in legendOnly ? legendLayers : orderedLayers"
        :key="layer.id"
        class="map-control__layer"
        :data-map-feature-row="layer.id"
      >
        <div v-if="!legendOnly" class="map-control__layer-heading">
          <label class="map-control__check map-control__layer-visibility">
            <input
              type="checkbox"
              :data-map-feature-id="layer.id"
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
              :aria-label="localization.translate('feature.moveUp', { title: layer.title })"
              :title="localization.translate('feature.up')"
              :disabled="disabled || index === 0"
              @click="moveFeature(layer.id, 'up')"
            >
              <MapControlIcon name="up" />
            </button>
            <button
              type="button"
              class="map-control__icon-button"
              :aria-label="localization.translate('feature.moveDown', { title: layer.title })"
              :title="localization.translate('feature.down')"
              :disabled="disabled || index === orderedLayers.length - 1"
              @click="moveFeature(layer.id, 'down')"
            >
              <MapControlIcon name="down" />
            </button>
          </div>
        </div>
        <div v-else class="map-control__legend" role="group" :aria-label="layer.title">
          <div class="map-control__legend-title">{{ layer.title }}</div>
          <div v-for="entry in layer.legend" :key="entry.id" class="map-control__legend-entry">
            <span
              class="map-control__legend-swatch"
              :style="styleForRule(ruleForEntry(layer, entry.ruleId) ?? layer.styles[0]!.style)"
              aria-hidden="true"
            ></span>
            <span>
              <span class="map-control__legend-label">{{ entry.label }}</span>
              <small v-if="entry.description" class="map-control__legend-description">
                {{ entry.description }}
              </small>
            </span>
          </div>
        </div>
      </div>
      <p v-if="legendOnly && legendLayers.length === 0" class="map-control__empty">
        {{ localization.translate('feature.legendEmpty') }}
      </p>
      <p v-else-if="orderedLayers.length === 0" class="map-control__empty">
        {{ localization.translate('feature.empty') }}
      </p>
    </div>
  </details>
</template>
