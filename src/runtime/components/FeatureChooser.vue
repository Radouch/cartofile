<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { CSSProperties } from 'vue'
import type { Geometry } from 'geojson'

import { matchingRule, pointSymbol } from '../editing/featureData'
import { geometryKind } from '../editing/geometry'
import { renderFeaturePopup } from '../featurePopup'
import { useLocalization } from '../localization/locale'
import type { FeatureScreenPositionV1, FeatureSelectionV1, ResolvedFeatureLayerV2 } from '../types'
import { placeNear } from './popupPlacement'

/**
 * The list shown when a click hits more than one feature, so the user can choose which one is meant.
 * Each row has the feature's symbol, its title and its legend entry. Hovering or focusing a row makes
 * that feature glow on the map.
 */
const props = defineProps<{
  choices: readonly FeatureSelectionV1[]
  layers: readonly ResolvedFeatureLayerV2[]
  position: FeatureScreenPositionV1
}>()

const emit = defineEmits<{
  choose: [selection: FeatureSelectionV1]
  close: []
  highlight: [geometry: unknown]
}>()

const localization = useLocalization()
const element = ref<HTMLElement>()
const list = ref<HTMLElement>()
const style = ref<CSSProperties>({})
const focused = ref<number>()

const rows = computed(() => props.choices.flatMap((selection) => {
  const layer = props.layers.find(({ id }) => id === selection.layerId)
  if (!layer) return []
  const properties = selection.properties as Parameters<typeof pointSymbol>[1]
  const kind = geometryKind(selection.geometry as Geometry) ?? 'Point'
  const rule = matchingRule(layer, properties, kind)
  const legend = layer.legend.find(({ ruleId }) => ruleId === rule?.id)?.label
  return [{
    selection,
    kind,
    symbol: pointSymbol(layer, properties, kind),
    title: renderFeaturePopup(layer, selection, localization.value.requestedLocale).title,
    detail: legend && legend !== layer.title ? `${legend} · ${layer.title}` : layer.title,
  }]
}))

function place(): void {
  const next = placeNear(element.value, props.position)
  if (next) style.value = next
}

function buttons(): HTMLButtonElement[] {
  return [...(list.value?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
}

function focusRow(index: number): void {
  const all = buttons()
  if (!all.length) return
  all[(index + all.length) % all.length]?.focus()
}

function onKeydown(event: KeyboardEvent): void {
  const root = element.value?.getRootNode()
  const active = root instanceof ShadowRoot || root instanceof Document ? root.activeElement : undefined
  const current = buttons().findIndex((button) => button === active)
  const moves: Record<string, number> = {
    ArrowDown: current + 1,
    ArrowUp: current < 0 ? -1 : current - 1,
    Home: 0,
    End: -1,
  }
  const next = moves[event.key]
  if (next === undefined) return
  event.preventDefault()
  focusRow(next)
}

function show(index: number | undefined): void {
  emit('highlight', index === undefined ? undefined : rows.value[index]?.selection.geometry)
}

function onFocus(index: number): void {
  focused.value = index
  show(index)
}

function onBlur(event: FocusEvent): void {
  if (element.value?.contains(event.relatedTarget as Node | null)) return
  focused.value = undefined
  show(undefined)
}

onMounted(() => {
  void nextTick(() => {
    place()
    focusRow(0)
  })
})
watch(() => [props.position, props.choices], () => void nextTick(place), { deep: true })
onBeforeUnmount(() => show(undefined))
</script>

<template>
  <article
    ref="element"
    class="map-feature-popup map-feature-chooser"
    :style="style"
    role="dialog"
    tabindex="-1"
    :aria-label="localization.translate('feature.choicesTitle', { count: rows.length })"
    @click.stop
    @keydown="onKeydown"
    @keydown.esc.stop.prevent="emit('close')"
  >
    <header class="map-feature-popup__header">
      <h2 class="map-feature-popup__title map-feature-chooser__title">
        {{ localization.translate('feature.choicesTitle', { count: rows.length }) }}
      </h2>
      <button
        type="button"
        class="map-feature-popup__close"
        :aria-label="localization.translate('feature.closeChoices')"
        @click="emit('close')"
      >
        <span aria-hidden="true">x</span>
      </button>
    </header>
    <ul ref="list" class="map-feature-chooser__list" @mouseleave="show(focused)">
      <li v-for="(row, index) in rows" :key="row.selection.layerId + '\u0000' + row.selection.featureId + '\u0000' + index">
        <button
          type="button"
          class="map-feature-chooser__item"
          @click="emit('choose', row.selection)"
          @mouseenter="show(index)"
          @focus="onFocus(index)"
          @blur="onBlur"
        >
          <span class="map-feature-chooser__mark" aria-hidden="true">
            <img v-if="row.symbol?.image" :src="row.symbol.image" alt="" class="map-feature-chooser__symbol" />
            <span
              v-else
              :class="row.kind === 'Point' ? 'map-edit-dot' : 'map-edit-kind map-edit-kind--' + row.kind"
              :style="{ '--kind-color': row.symbol?.color, backgroundColor: row.kind === 'Point' ? row.symbol?.color : undefined }"
            ></span>
          </span>
          <span class="map-feature-chooser__text">
            <span class="map-feature-chooser__name">{{ row.title }}</span>
            <span class="map-feature-chooser__detail">{{ row.detail }}</span>
          </span>
        </button>
      </li>
    </ul>
  </article>
</template>
