<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import type { CSSProperties } from 'vue'

import { useLocalization } from '../localization/locale'
import type { FeatureScreenPositionV1 } from '../types'
import type { RenderedFeaturePopupV2 } from '../featurePopup'
import PopupTemplateNode from './PopupTemplateNode.vue'
import { clampPopupPosition, placeNear } from './popupPlacement'

const props = defineProps<{
  popup: RenderedFeaturePopupV2
  position: FeatureScreenPositionV1
  compact?: boolean
  editAction?: 'suggest' | 'edit'
  canDelete?: boolean
  /** How many features the list this one was chosen from has; shows a way back to that list. */
  choiceCount?: number
}>()

const emit = defineEmits<{
  close: []
  zoom: []
  back: []
  editFeature: []
  deleteFeature: []
}>()

const popupElement = ref<HTMLElement>()
const localization = useLocalization()
const popupStyle = ref<CSSProperties>({})
let popupObserver: ResizeObserver | undefined
const manualPosition = ref<FeatureScreenPositionV1>()
const activePointer = ref<number>()
let dragStart: { origin: FeatureScreenPositionV1; pointer: FeatureScreenPositionV1 } | undefined
const moveKeys: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

const expanded = ref(false)
const detailId = `map-feature-detail-${useId()}`
const detailVisible = computed(() => !props.compact || expanded.value)
const detailNodes = computed(() => {
  const [first, ...rest] = props.popup.nodes
  // The sticky card header already shows the title. Skip only a matching leading heading,
  // not custom content elsewhere in the template.
  if (first?.type === 'element' && /^h[1-6]$/.test(first.tag) &&
    first.children.length === 1 && first.children[0]?.type === 'text' &&
    first.children[0].text.trim() === props.popup.title.trim()) return rest
  return props.popup.nodes
})

function updatePlacement(): void {
  if (manualPosition.value) {
    applyManualPosition(manualPosition.value)
    return
  }
  if (props.compact) {
    popupStyle.value = {}
    return
  }
  const style = placeNear(popupElement.value, props.position, true)
  if (style) popupStyle.value = style
}

function applyManualPosition(position: FeatureScreenPositionV1): void {
  const bounded = clampPopupPosition(popupElement.value, position)
  if (!bounded) return
  manualPosition.value = bounded
  popupStyle.value = { left: `${bounded.x}px`, top: `${bounded.y}px` }
}

function currentPosition(): FeatureScreenPositionV1 | undefined {
  const element = popupElement.value
  return element && { x: element.offsetLeft, y: element.offsetTop }
}

function startHeaderMove(event: PointerEvent) {
  if (event.target instanceof Element && !event.target.closest('button')) startMove(event)
}

function startMove(event: PointerEvent): void {
  if (event.button !== 0 || !event.isPrimary || activePointer.value !== undefined) return
  const origin = currentPosition()
  const handle = event.currentTarget
  if (!origin || !(handle instanceof HTMLElement)) return
  event.preventDefault()
  handle.setPointerCapture(event.pointerId)
  handle.focus({ preventScroll: true })
  activePointer.value = event.pointerId
  dragStart = { origin, pointer: { x: event.clientX, y: event.clientY } }
}

function movePopup(event: PointerEvent): void {
  if (activePointer.value !== event.pointerId || !dragStart) return
  applyManualPosition({
    x: dragStart.origin.x + event.clientX - dragStart.pointer.x,
    y: dragStart.origin.y + event.clientY - dragStart.pointer.y,
  })
}

function stopMove(event: PointerEvent): void {
  if (activePointer.value !== event.pointerId) return
  activePointer.value = undefined
  dragStart = undefined
}

function resetPlacement(): void {
  manualPosition.value = undefined
  updatePlacement()
}

function moveWithKeys(event: KeyboardEvent): void {
  if (event.key === 'Home') {
    event.preventDefault()
    event.stopPropagation()
    resetPlacement()
    return
  }
  const direction = moveKeys[event.key]
  const current = currentPosition()
  if (!direction || !current) return
  event.preventDefault()
  event.stopPropagation()
  const step = event.shiftKey ? 40 : 12
  applyManualPosition({ x: current.x + direction[0] * step, y: current.y + direction[1] * step })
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
  popupObserver = new ResizeObserver(updatePlacement)
  popupObserver.observe(popupElement.value)
  if (popupElement.value.offsetParent instanceof HTMLElement) {
    popupObserver.observe(popupElement.value.offsetParent)
  }
})
onBeforeUnmount(() => popupObserver?.disconnect())
watch(() => props.popup, () => {
  expanded.value = false
  manualPosition.value = undefined
  focusPopup()
})
watch(() => [props.compact, props.position], updatePlacement, { flush: 'post', deep: true })
</script>

<template>
  <article
    ref="popupElement"
    class="map-feature-popup"
    :class="{
      'map-feature-popup--compact': compact,
      'map-feature-popup--expanded': compact && expanded,
      'map-feature-popup--moved': manualPosition,
      'map-feature-popup--dragging': activePointer !== undefined,
    }"
    :style="popupStyle"
    role="dialog"
    tabindex="-1"
    :aria-label="popup.title"
    @click.stop
    @keydown.esc.stop.prevent="emit('close')"
  >
    <header
      class="map-feature-popup__header"
      @pointerdown="startHeaderMove"
      @pointermove="movePopup"
      @pointerup="stopMove"
      @pointercancel="stopMove"
      @lostpointercapture="stopMove"
    >
      <button
        type="button"
        class="map-feature-popup__grip"
        :aria-label="localization.translate('feature.moveDetails')"
        :title="localization.translate('feature.moveDetailsHint')"
        aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Home"
        @pointerdown.stop="startMove"
        @pointermove.stop="movePopup"
        @pointerup.stop="stopMove"
        @pointercancel.stop="stopMove"
        @lostpointercapture="stopMove"
        @keydown="moveWithKeys"
        @dblclick.prevent.stop="resetPlacement"
        @click="($event.detail === 0) && resetPlacement()"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3" />
        </svg>
      </button>
      <button
        v-if="choiceCount"
        type="button"
        class="map-feature-popup__back"
        :title="localization.translate('feature.backToChoices', { count: choiceCount })"
        :aria-label="localization.translate('feature.backToChoices', { count: choiceCount })"
        @click="emit('back')"
      >
        <span aria-hidden="true">‹</span>
      </button>
      <h2 class="map-feature-popup__title" :title="popup.title">{{ popup.title }}</h2>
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
          <button
            v-if="editAction"
            type="button"
            class="map-feature-popup__suggest"
            @click="emit('editFeature')"
          >{{ localization.translate(editAction === 'edit' ? 'editing.editFeature' : 'editing.suggestChange') }}</button>
          <button
            v-if="canDelete"
            type="button"
            class="map-feature-popup__zoom"
            @click="emit('deleteFeature')"
          >{{ localization.translate('editing.delete') }}</button>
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
