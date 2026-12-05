<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue'
import { readFeatureCollection, type RenderedEditableCollection } from '../editing/featureData'
import type { EditableCollection } from '../editing/types'
import { useLocalization } from '../localization/locale'
import { readPlaces, searchLayer, type Place } from '../search'
import type { FeatureSelectionV1, ResolvedFeatureLayerV2 } from '../types'

const props = defineProps<{ layers: readonly ResolvedFeatureLayerV2[]; edited?: ReadonlyMap<string, RenderedEditableCollection>; endpoint?: string }>()
const emit = defineEmits<{ feature: [FeatureSelectionV1]; place: [Place] }>()
const locale = useLocalization()
const t = computed(() => locale.value.translate)
const id = useId()
const root = ref<HTMLFormElement>()
const input = ref<HTMLInputElement>()
const open = ref(false)
const scope = ref<'layers' | 'places'>('layers')
const layerId = ref('')
const showLayerFilter = computed(() => scope.value === 'layers' && props.layers.length > 1)
const activeLayerId = computed(() =>
  props.layers.length > 1 && props.layers.some(layer => layer.id === layerId.value) ? layerId.value : '',
)
const query = ref('')
const cache = new Map<string, EditableCollection>()
const rows = shallowRef<ReturnType<typeof searchLayer>>([])
const places = shallowRef<Place[]>([])
const state = ref<'idle' | 'busy' | 'done' | 'partial' | 'error'>('idle')
let request: AbortController | undefined
const count = computed(() => rows.value.length + places.value.length)
function reset() {
  request?.abort()
  request = undefined
  rows.value = []
  places.value = []
  state.value = 'idle'
}
watch([query, scope], reset, { flush: 'sync' })
watch(activeLayerId, () => {
  // Before submit, just remember the choice. After submit, refine that same local search.
  if (!open.value || scope.value !== 'layers' || state.value === 'idle') return
  reset()
  void submit()
}, { flush: 'sync' })
function close(returnFocus = false) {
  if (!open.value) return
  if (returnFocus) input.value?.focus()
  open.value = false
  reset()
}

function closeOutside(event: PointerEvent) {
  if (root.value && !event.composedPath().includes(root.value)) close()
}

function closeOnBlur(event: FocusEvent) {
  if (event.relatedTarget instanceof Node && !root.value?.contains(event.relatedTarget)) close()
}

onMounted(() => root.value?.ownerDocument.addEventListener('pointerdown', closeOutside, true))
onBeforeUnmount(() => {
  root.value?.ownerDocument.removeEventListener('pointerdown', closeOutside, true)
  reset()
})

async function submit() {
  const term = query.value.trim()
  if (!term || state.value === 'busy') return
  open.value = true
  reset()
  const task = new AbortController()
  request = task
  state.value = 'busy'
  try {
    if (scope.value === 'places' && props.endpoint) {
      const url = new URL(props.endpoint)
      url.searchParams.set('q', term)
      url.searchParams.set('limit', '10')
      const response = await fetch(url, { signal: task.signal })
      if (!response.ok) throw new Error(String(response.status))
      const results = readPlaces(await response.json())
      if (task.signal.aborted) return
      places.value = results
    } else {
      const layers = activeLayerId.value
        ? props.layers.filter(layer => layer.id === activeLayerId.value)
        : props.layers
      const urls = [...new Set(layers.filter(l => !props.edited?.has(l.source.id)).map(l => l.source.data))]
      const loaded = await Promise.allSettled(urls.map(async url => {
        if (cache.has(url)) return
        const response = await fetch(url, { signal: task.signal })
        if (!response.ok) throw new Error(String(response.status))
        const data = readFeatureCollection(await response.json())
        if (!task.signal.aborted) cache.set(url, data)
      }))
      if (task.signal.aborted) return
      rows.value = layers.flatMap(layer => {
        const data = props.edited?.get(layer.source.id) ?? cache.get(layer.source.data)
        return data ? searchLayer(layer, data, term, locale.value.requestedLocale) : []
      }).sort((a, b) => a.rank - b.rank)
      if (loaded.some(r => r.status === 'rejected')) { state.value = 'partial'; return }
    }
    state.value = 'done'
  } catch {
    if (!task.signal.aborted) state.value = 'error'
  }
}
</script>

<template>
  <form
    ref="root"
    class="map-search"
    role="search"
    :aria-label="t('search.title')"
    @submit.prevent="submit"
    @focusout="closeOnBlur"
    @keydown.esc.stop.prevent="close(true)"
  >
    <div class="map-search__bar">
      <input
        ref="input"
        v-model="query"
        type="search"
        :aria-label="t('search.query')"
        :placeholder="t('search.placeholder')"
        :aria-controls="id"
        autocomplete="off"
        @focus="open = true"
        @click="open = true"
        @input="open = true"
      />
      <button type="submit" class="map-search__submit" :aria-label="t('search.go')" :title="t('search.go')" :disabled="!query.trim() || state === 'busy'">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false">
          <circle cx="10.5" cy="10.5" r="5.5" /><path d="m15 15 4 4" />
        </svg>
      </button>
    </div>

    <section v-show="open && (endpoint || showLayerFilter || state !== 'idle')" :id="id" class="map-search__details" :aria-label="t('search.title')">
      <fieldset v-if="endpoint" class="map-search__scopes">
        <legend class="visually-hidden">{{ t('search.scope') }}</legend>
        <label><input v-model="scope" class="visually-hidden" type="radio" :name="id + '-scope'" value="layers" /><span>{{ t('search.layers') }}</span></label>
        <label><input v-model="scope" class="visually-hidden" type="radio" :name="id + '-scope'" value="places" /><span>{{ t('search.places') }}</span></label>
      </fieldset>
      <label v-if="showLayerFilter" class="map-search__layer-filter">
        <span>{{ t('search.layerFilter') }}</span>
        <select v-model="layerId">
          <option value="">{{ t('search.allLayers') }}</option>
          <option v-for="layer in layers" :key="layer.id" :value="layer.id">{{ layer.title }}</option>
        </select>
      </label>
      <small v-if="scope === 'places'" class="map-search__credit">Photon · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a></small>
      <p class="map-search__status" role="status" aria-live="polite">
        <template v-if="state === 'busy'">{{ t('search.loading') }}</template>
        <template v-else-if="state === 'error'">{{ t('search.error') }}</template>
        <template v-else-if="state === 'partial'">{{ t('search.partial') }}</template>
        <template v-else-if="state === 'done' && !count">{{ t('search.empty') }}</template>
        <template v-if="count">{{ t('search.count', { count: Math.min(count, 30) }) }}</template>
      </p>
      <ul v-if="count" class="map-search__results">
        <li v-for="(row, i) in rows.slice(0, 30)" :key="i"><button type="button" @click="emit('feature', row.selection); close(true)">{{ row.title }} <small>{{ row.detail }}</small></button></li>
        <li v-for="(place, i) in places" :key="i"><button type="button" @click="emit('place', place); close(true)">{{ place.title }} <small>{{ place.detail }}</small></button></li>
      </ul>
    </section>
  </form>
</template>
