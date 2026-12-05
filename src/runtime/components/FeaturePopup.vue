<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import type { CSSProperties } from 'vue'

import { useLocalization } from '../localization/locale'
import type { FeatureScreenPositionV1 } from '../types'
import type { RenderedFeaturePopupV2 } from '../featurePopup'
import PopupTemplateNode from './PopupTemplateNode.vue'
import { placeNear } from './popupPlacement'

const props = defineProps<{
  popup: RenderedFeaturePopupV2
  position: FeatureScreenPositionV1
  compact?: boolean
  /** How many features the list this one was chosen from has; shows a way back to that list. */
  choiceCount?: number
}>()

const emit = defineEmits<{
  close: []
  zoom: []
  back: []
}>()

const popupElement = ref<HTMLElement>()
const localization = useLocalization()
const popupStyle = ref<CSSProperties>({})
let popupObserver: ResizeObserver | undefined

const expanded = ref(false)
const detailId = `map-feature-detail-${useId()}`
const detailVisible = computed(() => !props.compact || expanded.value)
const detailNodes = computed(() => {
  const [first, ...rest] = props.popup.nodes
  // The card already shows the title. Skip only a matching leading heading, not custom content.
  if (props.compact && first?.type === 'element' && /^h[1-6]$/.test(first.tag) &&
    first.children.length === 1 && first.children[0]?.type === 'text' &&
    first.children[0].text.trim() === props.popup.title.trim()) return rest
  return props.popup.nodes
})

function updatePlacement(): void {
  if (props.compact) {
    popupStyle.value = {}
    return
  }
  const style = placeNear(popupElement.value, props.position, true)
  if (style) popupStyle.value = style
}

function focusPopup(): void {
  void nextTick(() => {
    updatePlacement()
    popupElement.value?.focus({ preventScroll: true })
  })
}

onMounted(() => {
  focusPopup()
  if (typeof ResizeObserver === 'undefined' || !popupElement.value) return
  popupObserver = new ResizeObserver(() => {
    if (!props.compact) updatePlacement()
  })
  popupObserver.observe(popupElement.value)
})
onBeforeUnmount(() => popupObserver?.disconnect())
watch(() => props.popup, () => {
  expanded.value = false
  focusPopup()
})
watch(() => [props.compact, props.position], updatePlacement, { flush: 'post', deep: true })
</script>

<template>
  <article
    ref="popupElement"
    class="map-feature-popup"
    :class="{ 'map-feature-popup--compact': compact, 'map-feature-popup--expanded': compact && expanded }"
    :style="popupStyle"
    role="dialog"
    tabindex="-1"
    :aria-label="popup.title"
    @click.stop
    @keydown.esc.stop.prevent="emit('close')"
  >
    <header class="map-feature-popup__header">
      <button
        v-if="choiceCount"
        type="button"
        class="map-feature-popup__back"
        :aria-label="localization.translate('feature.backToChoices', { count: choiceCount })"
        @click="emit('back')"
      >
        <span aria-hidden="true">‹</span>
        <span v-if="!compact" class="map-feature-popup__back-label">
          {{ localization.translate('feature.backToChoices', { count: choiceCount }) }}
        </span>
      </button>
      <h2 v-if="compact" class="map-feature-popup__title">{{ popup.title }}</h2>
      <button
        v-if="compact"
        type="button"
        class="map-feature-popup__toggle"
        :aria-expanded="expanded"
        :aria-controls="detailId"
        @click="expanded = !expanded"
      >
        {{ localization.translate(expanded ? 'feature.collapseDetails' : 'feature.expandDetails') }}
      </button>
      <button
        type="button"
        class="map-feature-popup__close"
        :aria-label="localization.translate('feature.close')"
        @click="emit('close')"
      >
        <span aria-hidden="true">×</span>
      </button>
    </header>

    <div :id="detailId" v-show="detailVisible" class="map-feature-popup__details">
      <template v-if="detailVisible">
        <div class="map-feature-popup__body">
          <PopupTemplateNode
            v-for="(node, index) in detailNodes"
            :key="`${node.type}-${index}`"
            :node="node"
          />
          <p v-if="detailNodes.length === 0" class="map-feature-popup__empty">
            {{ localization.translate('feature.noDetails') }}
          </p>
        </div>

        <footer class="map-feature-popup__footer">
          <button type="button" class="map-feature-popup__zoom" @click="emit('zoom')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true" focusable="false">
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="m15.3 15.3 4.7 4.7M7.5 10.5h6M10.5 7.5v6" />
            </svg>
            <span>{{ localization.translate('feature.zoomTo') }}</span>
          </button>
        </footer>
      </template>
    </div>
  </article>
</template>
