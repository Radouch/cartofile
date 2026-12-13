<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import type { FeatureEditor } from '../editing/featureEditor'
import { useLocalization } from '../localization/locale'
import MapControlIcon from './MapControlIcon.vue'

type Addition = FeatureEditor['additions'][number]
const props = defineProps<{ additions: readonly Addition[]; disabled?: boolean; direct?: boolean }>()
const emit = defineEmits<{ choose: [Addition]; open: [] }>()
const localization = useLocalization()
const label = computed(() => localization.value.translate(props.direct ? 'editing.addFeature' : 'editing.suggestAdd'))
const menuId = useId()
const menu = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const open = ref(false)
const groups = computed(() => {
  const byLayer = new Map<string, { layer: Addition['layer']; items: Addition[] }>()
  for (const item of props.additions) {
    const group = byLayer.get(item.layer.id)
    if (group) group.items.push(item)
    else byLayer.set(item.layer.id, { layer: item.layer, items: [item] })
  }
  return [...byLayer.values()]
})
const kindLabels = { Point: 'editing.kindPoint', LineString: 'editing.kindLine', Polygon: 'editing.kindArea' } as const
const addLabels = { Point: 'editing.addPoint', LineString: 'editing.addLine', Polygon: 'editing.addArea' } as const

function focus() {
  trigger.value?.focus({ preventScroll: true })
}
function close(refocus = false) {
  open.value = false
  if (refocus) focus()
}
function choose(item: Addition) {
  close(true)
  emit('choose', item)
}
function toggle() {
  const first = props.additions[0]
  if (!first || props.disabled) return
  if (props.additions.length === 1) return choose(first)
  if (open.value) return close(true)
  emit('open')
  open.value = true
  void nextTick(() => menu.value?.querySelector('button')?.focus({ preventScroll: true }))
}
function onEscape(event: KeyboardEvent) {
  if (!open.value) return
  event.stopPropagation()
  event.preventDefault()
  close(true)
}
function onFocusOut(event: FocusEvent) {
  if (event.relatedTarget instanceof Node && event.currentTarget instanceof HTMLElement &&
    !event.currentTarget.contains(event.relatedTarget)) close()
}
watch(() => props.disabled, (disabled) => { if (disabled) close() })
defineExpose({ focus })
</script>

<template>
  <div v-if="additions.length" class="map-proposal-add" @keydown.esc="onEscape" @focusout="onFocusOut">
    <button
      ref="trigger"
      type="button"
      class="map-swipe-toggle map-proposal-add__toggle"
      :aria-expanded="additions.length > 1 ? open : undefined"
      :aria-controls="open ? menuId : undefined"
      :disabled="disabled"
      @click="toggle"
    >
      <MapControlIcon name="plus" class="map-swipe-toggle__icon" />
      {{ label }}
    </button>
    <ul v-if="open" :id="menuId" ref="menu" class="map-proposal-add__choices"
      :aria-label="label">
      <li v-for="group in groups" :key="group.layer.id" class="map-proposal-add__group">
        <div class="map-proposal-add__layer">{{ group.layer.title }}</div>
        <div class="map-proposal-add__kinds" role="group" :aria-label="group.layer.title">
          <button v-for="item in group.items" :key="item.kind" type="button" class="map-control__choice"
            :aria-label="localization.translate(addLabels[item.kind]) + ' · ' + group.layer.title"
            @click="choose(item)">
            {{ localization.translate(kindLabels[item.kind]) }}
          </button>
        </div>
      </li>
    </ul>
  </div>
</template>
