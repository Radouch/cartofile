<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue'
import type { CSSProperties } from 'vue'

import { useLocalization } from '../localization/locale'
import type { FeatureScreenPositionV1 } from '../types'
import type { RenderedFeaturePopupV2 } from '../featurePopup'
import PopupTemplateNode from './PopupTemplateNode.vue'
import { placeNear } from './popupPlacement'

const props = defineProps<{
  popup: RenderedFeaturePopupV2
  position: FeatureScreenPositionV1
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

function updatePlacement(): void {
  const style = placeNear(popupElement.value, props.position)
  if (style) popupStyle.value = style
}

function focusPopup(): void {
  void nextTick(() => {
    updatePlacement()
    popupElement.value?.focus()
  })
}

onMounted(focusPopup)
watch(() => [props.popup, props.position], focusPopup, { deep: true })
</script>

<template>
  <article
    ref="popupElement"
    class="map-feature-popup"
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
        @click="emit('back')"
      >
        <span aria-hidden="true">‹</span>
        {{ localization.translate('feature.backToChoices', { count: choiceCount }) }}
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

    <div class="map-feature-popup__body">
      <PopupTemplateNode
        v-for="(node, index) in popup.nodes"
        :key="`${node.type}-${index}`"
        :node="node"
      />
      <p v-if="popup.nodes.length === 0" class="map-feature-popup__empty">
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
  </article>
</template>
