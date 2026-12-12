<script setup lang="ts">
import { computed } from 'vue'

import type {
  MapStateStoreV2,
  ResolvedMapCompositionV2,
} from '../configuration/resolveMapState'
import { useLocalization } from '../localization/locale'
import MapControlIcon from './MapControlIcon.vue'
import type { ResolvedMapLayerV2 } from '../types'

const props = defineProps<{
  layers: readonly ResolvedMapLayerV2[]
  composition: ResolvedMapCompositionV2
  stateStore: MapStateStoreV2
  disabled?: boolean
}>()

const basemaps = computed(() => props.layers.filter((layer) => layer.role === 'base'))
const activeBasemap = computed(() =>
  basemaps.value.find((layer) => layer.id === props.composition.mapState.baseId),
)
const localization = useLocalization()

function selectBasemap(layerId: string): void {
  if (props.disabled) return
  props.stateStore.setBase(layerId)
}
</script>

<template>
  <details class="map-control map-control--basemaps">
    <summary class="map-control__summary">
      <MapControlIcon name="map" />
      <span>
        {{ localization.translate('basemap.summary') }}
        <small v-if="activeBasemap" class="map-control__summary-context">{{ activeBasemap.title }}</small>
      </span>
      <MapControlIcon name="chevron" class="map-control__chevron" />
    </summary>
    <div
      class="map-control__body"
      role="group"
      :aria-label="localization.translate('basemap.choices')"
    >
      <button
        v-for="layer in basemaps"
        :key="layer.id"
        class="map-control__choice"
        type="button"
        :data-map-base-id="layer.id"
        :aria-pressed="composition.mapState.baseId === layer.id"
        :disabled="disabled"
        @click="selectBasemap(layer.id)"
      >
        <span>{{ layer.title }}</span>
        <MapControlIcon name="check" class="map-control__selected" />
      </button>
      <p v-if="basemaps.length === 0" class="map-control__empty">
        {{ localization.translate('basemap.empty') }}
      </p>
    </div>
  </details>
</template>
