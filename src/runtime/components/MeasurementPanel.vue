<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { roundCoordinate, type Coordinates } from '../editing/featureData'
import { distanceInMeters, greatCircle, pathLength, ringArea, ringCrossesItself, samePosition } from '../editing/geometry'
import { useLocalization } from '../localization/locale'
import type { MeasuredSegment, MeasurementVisuals } from '../maplibre/viewportController'
import MapControlIcon from './MapControlIcon.vue'

import type { FeatureScreenPositionV1, MeasurementTool as Mode } from '../types'

const props = defineProps<{
  getCenter: () => Coordinates | undefined
  /** Where a place is on the screen, to recognize a click on the last point. */
  project?: (coordinates: Coordinates) => FeatureScreenPositionV1 | undefined
  tools?: readonly Mode[]
  disabled?: boolean
  /** Hides the panel under another one. The measurement goes on. */
  covered?: boolean
}>()
const modes = computed<readonly Mode[]>(() => props.tools ?? ['position', 'distance', 'area'])
const emit = defineEmits<{ active: [boolean]; draw: [MeasurementVisuals | undefined]; go: [Coordinates]; uncover: [] }>()
const locale = useLocalization()
const t = computed(() => locale.value.translate)
const mode = ref<Mode>(modes.value[0]!)
const open = ref(false)
const points = ref<Coordinates[]>([])
/** The place under the mouse, which the unfinished route follows. */
const pointer = ref<Coordinates>()
/** A finished route stays on the map. The next click starts a new one. */
const finished = ref(false)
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
  return format(mode.value === 'area' ? ringArea(points.value) : pathLength(points.value))
})

function format(value: number) {
  return new Intl.NumberFormat(locale.value.effectiveLocale, { maximumSignificantDigits: 6 }).format(value / units.value[unit.value]!) + ' ' + unit.value
}

/** Labels on the map are read at a glance, so they have fewer decimals than the result. */
function formatSegment(from: Coordinates, to: Coordinates) {
  const value = distanceInMeters(from, to) / units.value[unit.value]!
  const maximumFractionDigits = value >= 100 ? 1 : value >= 10 ? 2 : 3
  return new Intl.NumberFormat(locale.value.effectiveLocale, { maximumFractionDigits }).format(value) + ' ' + unit.value
}
function measureSegment(from: Coordinates, to: Coordinates): MeasuredSegment {
  return { path: greatCircle(from, to), label: formatSegment(from, to) }
}
const segments = computed(() => mode.value === 'distance'
  ? points.value.slice(1).map((point, index) => measureSegment(points.value[index]!, point))
  : [])
const live = computed(() => {
  const last = points.value.at(-1)
  if (mode.value !== 'distance' || finished.value || !last || !pointer.value) return
  const next = continueFrom(last, pointer.value)
  if (samePosition(last, next)) return
  return { ...measureSegment(last, next), total: format(pathLength([...points.value, next])) }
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
  finished.value = false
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
  if (open.value && props.covered) {
    emit('uncover')
    return
  }
  open.value = !open.value
  emit('active', open.value)
  clear()
  if (!open.value) trigger.value?.focus()
}
function wrap(lng: number) {
  return ((lng + 180) % 360 + 360) % 360 - 180
}
/** The same place with a longitude next to the previous point, also across the antimeridian. */
function continueFrom(previous: Coordinates, [lng, lat]: Coordinates): Coordinates {
  const wrapped = wrap(lng)
  return [wrapped + 360 * Math.round((previous[0] - wrapped) / 360), lat]
}
function isNear(left: Coordinates, right: Coordinates) {
  const a = props.project?.(left)
  const b = props.project?.(right)
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) <= 6 : samePosition(left, right)
}
/** Takes a click on the map. The second click of a double click lands on the last point and ends the route. */
function handleMapPoint(coordinates: Coordinates) {
  if (!open.value) return false
  const last = points.value.at(-1)
  if (mode.value !== 'distance' || finished.value || !last) return addPoint(coordinates)
  const next = continueFrom(last, coordinates)
  if (isNear(last, next)) finish()
  else addPoint(next)
  return true
}
function finish() {
  if (open.value && mode.value === 'distance' && points.value.length > 1) finished.value = true
}
function setPointer(coordinates: Coordinates | undefined) {
  pointer.value = open.value ? coordinates : undefined
}
function undo() {
  finished.value = false
  points.value.pop()
}
function addPoint([lng, lat]: Coordinates) {
  if (!open.value) return false
  if (finished.value) clear()
  const wrapped = wrap(lng)
  if (mode.value === 'position') {
    points.value = [[wrapped, lat]]
    latitude.value = String(roundCoordinate(lat))
    longitude.value = String(roundCoordinate(wrapped))
  } else {
    const previous = points.value.at(-1)
    const next: Coordinates = previous ? continueFrom(previous, [lng, lat]) : [wrapped, lat]
    if (!previous || !samePosition(previous, next)) points.value.push(next)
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
const visuals = computed<MeasurementVisuals | undefined>(() => points.value.length ? {
  kind: mode.value === 'position' ? 'Point' : mode.value === 'area' && !invalid.value ? 'Polygon' : 'LineString',
  vertices: points.value.map((point) => [...point]),
  segments: mode.value === 'area' && invalid.value
    ? [{ path: points.value.map((point) => [...point]), label: '' }]
    : segments.value,
  ...(live.value ? { live: { path: live.value.path, label: live.value.label } } : {}),
} : undefined)
watch(visuals, (next) => emit('draw', next))
onBeforeUnmount(() => {
  if (open.value) { emit('active', false); emit('draw', undefined) }
})
defineExpose({ addPoint, handleMapPoint, setPointer, finish, mode })
</script>

<template>
  <button
    ref="trigger"
    class="map-swipe-toggle map-tool-toggle"
    :title="t('measure.title')"
    :class="{ 'is-active': open }"
    type="button"
    :disabled="disabled"
    :aria-expanded="open && !covered"
    :aria-controls="panelId"
    @click="toggle"
  >
    <svg class="map-swipe-toggle__icon map-measure__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M3 8h18v8H3zM7 8v4m4-4v3m4-3v4m4-4v3" />
    </svg>
    <span>{{ t('measure.title') }}</span>
  </button>

  <section v-if="open && !covered" :id="panelId" class="map-measure" :aria-labelledby="panelId + '-title'" @keydown.esc.stop="toggle">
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
      <p class="map-measure__hint">{{ t(finished ? 'measure.finishedHint' : `measure.${mode}Hint`) }}</p>

      <div v-if="mode !== 'position' || result" class="map-measure__result" :class="{ 'is-invalid': invalid }">
        <span class="map-measure__result-label">{{ t('measure.result') }}</span>
        <!-- The value that follows the mouse is only shown. Screen readers get the result of placed points. -->
        <span v-if="live || !result" class="map-measure__value" aria-hidden="true">{{ live?.total ?? '—' }}</span>
        <output aria-live="polite" :class="{ 'visually-hidden': live }">{{ result }}</output>
        <span v-if="mode === 'distance'" class="map-measure__segment" :aria-hidden="live ? 'true' : undefined">
          {{ t(live ? 'measure.currentSegment' : 'measure.lastSegment') }}: {{ (live ?? segments.at(-1))?.label ?? '—' }}
        </span>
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
          <label><span class="map-measure__unit-label">{{ t('measure.unit') }}</span>
            <select v-model="unit"><option v-for="(_, symbol) in units" :key="symbol">{{ symbol }}</option></select>
          </label>
          <button class="map-measure__button" type="button" @click="addCenter">{{ t('measure.center') }}</button>
        </div>
        <div class="map-measure__actions">
          <button class="map-measure__button map-measure__button--quiet" type="button" :disabled="!points.length" @click="undo">{{ t('measure.undo') }}</button>
          <button class="map-measure__button map-measure__button--quiet" type="button" :disabled="!points.length" @click="clear">{{ t('measure.clear') }}</button>
        </div>
      </template>
    </div>
  </section>
</template>
