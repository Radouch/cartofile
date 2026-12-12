<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import type { Geometry } from 'geojson'
import { roundCoordinate, type Coordinates } from '../editing/featureData'
import { pathLength, ringArea, ringCrossesItself, shapeGeometry } from '../editing/geometry'
import { useLocalization } from '../localization/locale'
import MapControlIcon from './MapControlIcon.vue'

import type { MeasurementTool as Mode } from '../types'

const props = defineProps<{ getCenter: () => Coordinates | undefined; tools?: readonly Mode[]; disabled?: boolean }>()
const modes = computed<readonly Mode[]>(() => props.tools ?? ['position', 'distance', 'area'])
const emit = defineEmits<{ active: [boolean]; draw: [Geometry | undefined]; go: [Coordinates] }>()
const locale = useLocalization()
const t = computed(() => locale.value.translate)
const mode = ref<Mode>(modes.value[0]!)
const open = ref(false)
const points = ref<Coordinates[]>([])
const latitude = ref('')
const longitude = ref('')
const panelId = useId()
const trigger = ref<HTMLButtonElement>()
const unit = ref(mode.value === 'area' ? 'km²' : 'km')
const nauticalMile = 1852
const imperialNauticalMile = 6080 * 0.3048
const lengths = { m: 1, km: 1000, mi: 1609.344, nmi: nauticalMile, 'UK nmi': imperialNauticalMile, 'UK nl': 3 * imperialNauticalMile }
const areas = { 'm²': 1, 'km²': 1e6, ac: 4046.8564224, 'mi²': lengths.mi ** 2, 'nmi²': nauticalMile ** 2, 'UK nmi²': imperialNauticalMile ** 2 }
const units = computed<Record<string, number>>(() => mode.value === 'area' ? areas : lengths)
const invalid = computed(() => mode.value === 'area' && points.value.length >= 3 && ringCrossesItself(points.value))
const result = computed(() => {
  if (invalid.value) return t.value('measure.invalid')
  if (mode.value === 'position') {
    const point = points.value[0]
    return point ? [dms(point[1], 'N', 'S'), dms(point[0], 'E', 'W')].join(', ') : ''
  }
  if (points.value.length < (mode.value === 'area' ? 3 : 2)) return ''
  const value = mode.value === 'area' ? ringArea(points.value) : pathLength(points.value)
  return new Intl.NumberFormat(locale.value.effectiveLocale, { maximumSignificantDigits: 6 }).format(value / units.value[unit.value]!) + ' ' + unit.value
})

function dms(value: number, positive: string, negative: string) {
  const seconds = Math.round(Math.abs(value) * 360000) / 100
  return Math.floor(seconds / 3600) + '° ' + Math.floor(seconds % 3600 / 60) + '′ ' + Number((seconds % 60).toFixed(2)) + '″ ' + (value < 0 ? negative : positive)
}

// Accept decimal degrees or degrees, minutes and seconds with an optional hemisphere.
function angle(input: string, axis: 'lat' | 'lon') {
  const match = input.trim().toUpperCase().match(/^([+-]?\d+(?:[.,]\d+)?)\s*°?\s*(?:(\d+(?:[.,]\d+)?)\s*['′]\s*)?(?:(\d+(?:[.,]\d+)?)\s*["″]\s*)?([NSEW])?$/)
  if (!match) return
  const degrees = Number(match[1]!.replace(',', '.'))
  const minutes = Number((match[2] ?? '0').replace(',', '.'))
  const seconds = Number((match[3] ?? '0').replace(',', '.'))
  const hemisphere = match[4]
  if (hemisphere && !(axis === 'lat' ? 'NS' : 'EW').includes(hemisphere)) return
  const value = Math.abs(degrees) + minutes / 60 + seconds / 3600
  if (minutes >= 60 || seconds >= 60 || value > (axis === 'lat' ? 90 : 180)) return
  return (hemisphere ? 'SW'.includes(hemisphere) : input.trim().startsWith('-')) ? -value : value
}
const entered = computed<Coordinates | undefined>(() => {
  const lat = angle(latitude.value, 'lat')
  const lng = angle(longitude.value, 'lon')
  if (lat !== undefined && lng !== undefined) return [lng, lat]
})

function clear() {
  points.value = []
  latitude.value = ''
  longitude.value = ''
}
function changeMode(next: Mode) {
  if (next === mode.value) return
  mode.value = next
  unit.value = next === 'area' ? 'km²' : 'km'
  clear()
}
function toggle() {
  open.value = !open.value
  emit('active', open.value)
  clear()
  if (!open.value) trigger.value?.focus()
}
function addPoint([lng, lat]: Coordinates) {
  if (!open.value) return false
  const wrapped = ((lng + 180) % 360 + 360) % 360 - 180
  if (mode.value === 'position') {
    points.value = [[wrapped, lat]]
    latitude.value = String(roundCoordinate(lat))
    longitude.value = String(roundCoordinate(wrapped))
  } else {
    const previous = points.value.at(-1)
    const nextLng = previous ? wrapped + 360 * Math.round((previous[0] - wrapped) / 360) : wrapped
    if (!previous || previous[0] !== nextLng || previous[1] !== lat) points.value.push([nextLng, lat])
  }
  return true
}
function addCenter() {
  const point = props.getCenter()
  if (point) addPoint(point)
}
function go() {
  if (!entered.value) return
  const point = entered.value
  addPoint(point)
  emit('go', point)
}
watch(() => [...points.value], (vertices) => {
  let geometry: Geometry | undefined
  if (vertices.length === 1) geometry = { type: 'Point', coordinates: [...vertices[0]!] }
  else if (vertices.length > 1) geometry = shapeGeometry(mode.value === 'area' && vertices.length >= 3 && !invalid.value ? 'Polygon' : 'LineString', vertices)
  emit('draw', geometry)
})
onBeforeUnmount(() => {
  if (open.value) { emit('active', false); emit('draw', undefined) }
})
defineExpose({ addPoint })
</script>

<template>
  <button
    ref="trigger"
    class="map-swipe-toggle"
    :class="{ 'is-active': open }"
    type="button"
    :disabled="disabled"
    :aria-expanded="open"
    :aria-controls="panelId"
    @click="toggle"
  >
    <svg class="map-swipe-toggle__icon map-measure__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M3 8h18v8H3zM7 8v4m4-4v3m4-3v4m4-4v3" />
    </svg>
    <span>{{ t('measure.title') }}</span>
  </button>

  <section v-if="open" :id="panelId" class="map-measure" :aria-labelledby="panelId + '-title'" @keydown.esc.stop="toggle">
    <header class="map-swipe-panel__header">
      <h2 :id="panelId + '-title'" class="map-swipe-panel__title">{{ t('measure.title') }}</h2>
      <button class="map-swipe-panel__close map-measure__close" type="button" :aria-label="t('measure.close')" @click="toggle">
        <MapControlIcon name="close" />
      </button>
    </header>

    <fieldset v-if="modes.length > 1" class="map-measure__modes">
      <legend class="visually-hidden">{{ t('measure.mode') }}</legend>
      <label v-for="item in modes" :key="item" class="map-measure__mode">
        <input class="visually-hidden" type="radio" :name="panelId + '-mode'" :value="item" :checked="mode === item" @change="changeMode(item)" />
        <span>{{ t(`measure.${item}`) }}</span>
      </label>
    </fieldset>

    <div class="map-measure__body">
      <p class="map-measure__hint">{{ t(`measure.${mode}Hint`) }}</p>

      <div v-if="mode !== 'position' || result" class="map-measure__result" :class="{ 'is-invalid': invalid }">
        <span class="map-measure__result-label">{{ t('measure.result') }}</span>
        <span v-if="!result" class="map-measure__empty" aria-hidden="true">—</span>
        <output aria-live="polite">{{ result }}</output>
      </div>

      <form v-if="mode === 'position'" class="map-measure__position" @submit.prevent="go">
        <div class="map-measure__coordinates">
          <label>{{ t('measure.lat') }}<input v-model="latitude" autocomplete="off" spellcheck="false" placeholder="50.0870" /></label>
          <label>{{ t('measure.lng') }}<input v-model="longitude" autocomplete="off" spellcheck="false" placeholder="14.4210" /></label>
        </div>
        <button class="map-measure__button map-measure__button--primary" :disabled="!entered">{{ t('measure.go') }}</button>
      </form>
      <template v-else>
        <div class="map-measure__options">
          <label>{{ t('measure.unit') }}
            <select v-model="unit"><option v-for="(_, symbol) in units" :key="symbol">{{ symbol }}</option></select>
          </label>
          <button class="map-measure__button" type="button" @click="addCenter">{{ t('measure.center') }}</button>
        </div>
        <div class="map-measure__actions">
          <button class="map-measure__button map-measure__button--quiet" type="button" :disabled="!points.length" @click="points.pop()">{{ t('measure.undo') }}</button>
          <button class="map-measure__button map-measure__button--quiet" type="button" :disabled="!points.length" @click="clear">{{ t('measure.clear') }}</button>
        </div>
      </template>
    </div>
  </section>
</template>
