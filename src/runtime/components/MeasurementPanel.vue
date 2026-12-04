<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import type { Geometry } from 'geojson'
import { roundCoordinate, type Coordinates } from '../editing/featureData'
import { pathLength, ringArea, ringCrossesItself, shapeGeometry } from '../editing/geometry'
import { useLocalization } from '../localization/locale'

import type { MeasurementTool as Mode } from '../types'

const props = defineProps<{ getCenter: () => Coordinates | undefined; tools?: readonly Mode[] }>()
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
  <button ref="trigger" class="map-swipe-toggle" type="button" :aria-expanded="open" :aria-controls="panelId" @click="toggle">{{ t('measure.title') }}</button>
  <section v-if="open" :id="panelId" class="map-measure" :aria-label="t('measure.title')" @keydown.esc.stop="toggle">
    <div class="map-measure__row">
      <select :aria-label="t('measure.title')" :value="mode" @change="changeMode(($event.target as HTMLSelectElement).value as Mode)">
        <option v-for="item in modes" :key="item" :value="item">{{ t(`measure.${item}`) }}</option>
      </select>
      <button type="button" :aria-label="t('measure.close')" @click="toggle">×</button>
    </div>
    <p>{{ t(`measure.${mode}Hint`) }}</p>
    <form v-if="mode === 'position'" @submit.prevent="go">
      <label>{{ t('measure.lat') }}<input v-model="latitude" /></label>
      <label>{{ t('measure.lng') }}<input v-model="longitude" /></label>
      <button :disabled="!entered">{{ t('measure.go') }}</button>
    </form>
    <template v-else>
      <button type="button" @click="addCenter">{{ t('measure.center') }}</button>
      <label>{{ t('measure.unit') }}
        <select v-model="unit"><option v-for="(_, symbol) in units" :key="symbol">{{ symbol }}</option></select>
      </label>
      <div class="map-measure__row">
        <button type="button" :disabled="!points.length" @click="points.pop()">{{ t('editing.undoVertex') }}</button>
        <button type="button" :disabled="!points.length" @click="clear">{{ t('measure.clear') }}</button>
      </div>
    </template>
    <output aria-live="polite">{{ result }}</output>
  </section>
</template>

<style scoped>
.map-measure { position: absolute; bottom: calc(100% + .4rem); left: 0; width: min(17rem, 85cqw); max-height: 65cqh; overflow: auto; display: grid; gap: .45rem; padding: .7rem; background: var(--map-paper); color: var(--map-ink); border: 1px solid #999; border-radius: .3rem; font: .85rem/1.35 system-ui, sans-serif; }
.map-measure p { margin: 0; }
.map-measure form, .map-measure label { display: grid; gap: .2rem; }
.map-measure form { gap: .4rem; }
.map-measure__row { display: flex; justify-content: space-between; gap: .4rem; }
.map-measure button, .map-measure select, .map-measure input { min-height: 2rem; min-width: 0; font: inherit; }
.map-measure output { font-weight: 650; }
</style>
