<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, useId, watch } from 'vue'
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
const trigger = ref<HTMLButtonElement>()
const input = ref<HTMLInputElement>()
const open = ref(false)
const scope = ref<'layers' | 'places'>('layers')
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
onBeforeUnmount(reset)
async function toggle() {
  open.value = !open.value
  reset()
  await nextTick()
  if (open.value) input.value?.focus()
  else trigger.value?.focus()
}
async function submit() {
  reset()
  const term = query.value.trim()
  if (!term) return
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
      const urls = [...new Set(props.layers.filter(l => !props.edited?.has(l.source.id)).map(l => l.source.data))]
      const loaded = await Promise.allSettled(urls.map(async url => {
        if (cache.has(url)) return
        const response = await fetch(url, { signal: task.signal })
        if (!response.ok) throw new Error(String(response.status))
        const data = readFeatureCollection(await response.json())
        if (!task.signal.aborted) cache.set(url, data)
      }))
      if (task.signal.aborted) return
      rows.value = props.layers.flatMap(layer => {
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
  <div class="map-search" @keydown.esc.stop="open && toggle()">
    <button ref="trigger" class="map-swipe-toggle" type="button" :aria-expanded="open" :aria-controls="id" @click="toggle">{{ t('search.title') }}</button>
    <section v-if="open" :id="id" :aria-label="t('search.title')">
      <form role="search" @submit.prevent="submit">
        <select v-if="endpoint" v-model="scope" :aria-label="t('search.scope')">
          <option value="layers">{{ t('search.layers') }}</option>
          <option value="places">{{ t('search.places') }}</option>
        </select>
        <div><input ref="input" v-model="query" type="search" :aria-label="t('search.query')" :placeholder="t('search.query')" /><button :disabled="!query.trim() || state === 'busy'">{{ t('search.go') }}</button></div>
      </form>
      <small v-if="scope === 'places'">Photon · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a></small>
      <p role="status" aria-live="polite">
        <template v-if="state === 'busy'">{{ t('search.loading') }}</template>
        <template v-else-if="state === 'error'">{{ t('search.error') }}</template>
        <template v-else-if="state === 'partial'">{{ t('search.partial') }}</template>
        <template v-else-if="state === 'done' && !count">{{ t('search.empty') }}</template>
        <template v-if="count">{{ t('search.count', { count: Math.min(count, 30) }) }}</template>
      </p>
      <ul v-if="count">
        <li v-for="(row, i) in rows.slice(0, 30)" :key="i"><button @click="emit('feature', row.selection); toggle()">{{ row.title }} <small>{{ row.detail }}</small></button></li>
        <li v-for="(place, i) in places" :key="i"><button @click="emit('place', place); toggle()">{{ place.title }} <small>{{ place.detail }}</small></button></li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.map-search { position: absolute; z-index: 4; left: 4.25rem; top: .75rem; }
.map-search section { position: absolute; top: calc(100% + .35rem); left: 0; width: min(19rem, calc(100cqw - 5rem)); max-height: 60cqh; overflow: auto; padding: .65rem; background: var(--map-paper); color: var(--map-ink); border: 1px solid #999; border-radius: .3rem; font: .85rem/1.4 system-ui, sans-serif; }
form { display: grid; gap: .4rem; }
form div { display: flex; gap: .25rem; }
input { flex: 1; min-width: 0; }
button, select, input { min-height: 2rem; font: inherit; }
ul { list-style: none; padding: 0; margin: 0; }
li button { width: 100%; text-align: left; background: transparent; color: inherit; border: 0; border-top: 1px solid #ccc; padding: .4rem; }
li button:hover { background: #e8eee9; }
li small { display: block; }
p { margin: .25rem 0; }
p:empty { display: none; }
</style>
