<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'

import type {
  MapStateStoreV2,
  ResolvedMapCompositionV2,
} from '../configuration/resolveMapState'
import { collectAttributions } from '../maplibre/createConfiguredStyle'
import { createSwipeController, type SwipeController } from '../maplibre/swipeController'
import type { MapWarning } from '../maplibre/viewportController'
import { useLocalization } from '../localization/locale'
import { renderFeaturePopup, type RenderedFeaturePopupV2 } from '../featurePopup'
import type {
  FeatureScreenPositionV1,
  FeatureSelectionV1,
  InitialView,
  MapProjection,
  ResolvedFeatureLayerV2,
  ResolvedMapLayerV2,
} from '../types'
import FeatureChooser from './FeatureChooser.vue'
import FeaturePopup from './FeaturePopup.vue'
import MapAttribution from './MapAttribution.vue'
import MapLayerPanel from './MapLayerPanel.vue'
import MapNavigationControls from './MapNavigationControls.vue'
import PolarNoDataNote from './PolarNoDataNote.vue'
import { mapWarningMessageKeys } from './mapWarning'
import SwipeDivider from './SwipeDivider.vue'

const props = defineProps<{
  initialView: InitialView
  interactionMode: 'direct' | 'cooperative'
  /** Pixels around a click or tap that count as hitting a feature. */
  clickTolerance?: number
  projectionSwitcher: boolean
  layers: readonly ResolvedMapLayerV2[]
  featureLayers: readonly ResolvedFeatureLayerV2[]
  composition: ResolvedMapCompositionV2
  stateStore: MapStateStoreV2
  accessibleName: string
  onReady: () => void
  onFatal: (error: Error) => void
}>()

const primaryContainer = ref<HTMLElement>()
const secondaryContainer = ref<HTMLElement>()
const dividerPosition = ref(50)
const currentProjection = ref<MapProjection>(props.initialView.projection)
const status = ref<'loading' | 'ready' | 'fatal'>('loading')
const warning = ref<MapWarning>()
const fatalMessage = ref('')
const selectedFeature = ref<FeatureSelectionV1>()
const selectedFeaturePosition = ref<FeatureScreenPositionV1>()
const selectedPane = ref<'left' | 'right'>('left')
/** Every feature near the last click, when there was more than one. */
const featureChoices = ref<readonly FeatureSelectionV1[]>()
const localization = useLocalization()
const polarNoDataNoteId = `map-polar-no-data-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`
const secondaryClip = computed(() => `inset(0 0 0 ${dividerPosition.value}%)`)
const primaryClip = computed(() => `inset(0 ${100 - dividerPosition.value}% 0 0)`)
const swipe = computed(() => props.composition.swipe!)
const attributions = computed(() =>
  props.composition.swipe
    ? collectAttributions([props.composition.swipe.left, props.composition.swipe.right])
    : [],
)
const secondaryInteractive = computed(() => swipe.value.right.features.length > 0)
const selectedPopup = computed<RenderedFeaturePopupV2 | undefined>(() => {
  const selection = selectedFeature.value
  if (!selection) return undefined
  const layer = props.composition.features.find((candidate) => candidate.id === selection.layerId)
  return layer ? renderFeaturePopup(layer, selection, localization.value.requestedLocale) : undefined
})

let controller: SwipeController | undefined
let resizeObserver: ResizeObserver | undefined

function initializeIfVisible(): void {
  if (controller || !primaryContainer.value || !secondaryContainer.value) return

  const bounds = primaryContainer.value.getBoundingClientRect()
  if (bounds.width === 0 || bounds.height === 0) return
  const swipeComposition = props.composition.swipe
  if (!swipeComposition) return

  controller = createSwipeController({
    primaryContainer: primaryContainer.value,
    secondaryContainer: secondaryContainer.value,
    initialView: props.initialView,
    interactionMode: props.interactionMode,
    ...(props.clickTolerance === undefined ? {} : { clickTolerance: props.clickTolerance }),
    accessibleName: props.accessibleName,
    locale: localization.value.mapLibreLocale,
    primaryLayers: swipeComposition.left,
    secondaryLayers: swipeComposition.right,
    primaryFeatureInteractive: true,
    secondaryFeatureInteractive: true,
    callbacks: {
      onReady() {
        status.value = 'ready'
        props.onReady()
      },
      onWarning(nextWarning) {
        warning.value = nextWarning
      },
      onFatal(error) {
        status.value = 'fatal'
        fatalMessage.value = error.message
        props.onFatal(error)
      },
      onFeatureSelect(pane, selection, position) {
        clearChoices()
        selectedPane.value = pane
        selectedFeature.value = selection
        selectedFeaturePosition.value = position
      },
      onFeatureChoices(pane, selections, position) {
        clearChoices()
        selectedPane.value = pane
        selectedFeature.value = undefined
        featureChoices.value = selections
        selectedFeaturePosition.value = position
      },
      onFeatureClear() {
        closeFeaturePopup()
      },
      onFeaturePosition(pane, position) {
        if (selectedPane.value === pane) selectedFeaturePosition.value = position
      },
    },
  })
  syncPolarNoDataDescription()
}

function zoomIn(): void {
  controller?.zoomIn()
}

function zoomOut(): void {
  controller?.zoomOut()
}

function setProjection(projection: MapProjection): void {
  if (status.value !== 'ready' || projection === currentProjection.value) return
  controller?.setProjection(projection)
  currentProjection.value = projection
}

function syncPolarNoDataDescription(): void {
  const described = status.value === 'ready' && currentProjection.value === 'globe'
    ? polarNoDataNoteId
    : undefined

  for (const container of [primaryContainer.value, secondaryContainer.value]) {
    const canvas = container?.querySelector<HTMLElement>('.maplibregl-canvas')
    if (!canvas) continue
    if (described) {
      canvas.setAttribute('aria-describedby', described)
    } else {
      canvas.removeAttribute('aria-describedby')
    }
  }
}

function dismissWarning(): void {
  warning.value = undefined
}

function clearChoices(): void {
  if (featureChoices.value) controller?.setHighlight(selectedPane.value, undefined)
  featureChoices.value = undefined
}

function closeFeaturePopup(): void {
  clearChoices()
  selectedFeature.value = undefined
  selectedFeaturePosition.value = undefined
  const container = selectedPane.value === 'right' ? secondaryContainer.value : primaryContainer.value
  container?.querySelector<HTMLElement>('.maplibregl-canvas')?.focus()
}

function chooseFeature(selection: FeatureSelectionV1): void {
  selectedFeature.value = selection
  // The popup keeps the chosen feature glowing, so it is clear which one it is about.
  controller?.setHighlight(selectedPane.value, selection.geometry)
}

function backToChoices(): void {
  selectedFeature.value = undefined
}

function zoomToSelectedFeature(): void {
  if (!selectedFeature.value) return
  controller?.zoomToFeature(selectedPane.value, selectedFeature.value)
}

watch(
  () => props.composition,
  (nextComposition) => {
    if (nextComposition.swipe) {
      controller?.setComposition(nextComposition.swipe.left, nextComposition.swipe.right)
    }
    if (!nextComposition.features.some((layer) => layer.id === selectedFeature.value?.layerId)) {
      closeFeaturePopup()
    }
  },
)

watch(
  [status, currentProjection],
  () => syncPolarNoDataDescription(),
  { flush: 'post' },
)

onMounted(() => {
  resizeObserver = new ResizeObserver(() => {
    initializeIfVisible()
    controller?.resize()
  })

  if (primaryContainer.value) resizeObserver.observe(primaryContainer.value)
  initializeIfVisible()
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  controller?.dispose()
})
</script>

<template>
  <div
    class="map-presentation map-presentation--swipe"
    :class="{ 'map-presentation--polar': status === 'ready' && currentProjection === 'globe' }"
    :aria-busy="status === 'loading'"
  >
    <div ref="primaryContainer" class="map-presentation__map map-presentation__map--left"></div>
      <div
        class="map-presentation__secondary-clip"
        :class="{ 'map-presentation__secondary-clip--interactive': secondaryInteractive }"
        :style="{ clipPath: secondaryClip }"
        :aria-hidden="secondaryInteractive ? undefined : 'true'"
        :inert="!secondaryInteractive"
    >
      <div ref="secondaryContainer" class="map-presentation__map map-presentation__map--right"></div>
    </div>

    <div class="map-presentation__label-clip" :style="{ clipPath: primaryClip }" aria-hidden="true">
      <div class="map-presentation__label map-presentation__label--left">
        {{ swipe.left.label }}
      </div>
    </div>
    <div class="map-presentation__label-clip" :style="{ clipPath: secondaryClip }" aria-hidden="true">
      <div class="map-presentation__label map-presentation__label--right">
        {{ swipe.right.label }}
      </div>
    </div>

    <SwipeDivider
      v-model="dividerPosition"
      :disabled="status !== 'ready'"
       :left-label="swipe.left.label"
       :right-label="swipe.right.label"
    />

    <MapLayerPanel
      :layers="layers"
      :feature-layers="featureLayers"
      :composition="composition"
      :state-store="stateStore"
      :disabled="status !== 'ready'"
    />

    <MapNavigationControls
      :status="status"
      :projection-switcher="projectionSwitcher"
      :projection="currentProjection"
      @zoom-in="zoomIn"
      @zoom-out="zoomOut"
      @update:projection="setProjection"
    />

    <p v-if="status === 'loading'" class="map-presentation__status" role="status">
      {{ localization.translate('map.loading') }}
    </p>
    <p v-else-if="status === 'fatal'" class="map-presentation__status map-presentation__status--error" role="alert">
      {{ localization.translate('map.startError') }} {{ fatalMessage }}
    </p>
    <div v-if="warning && status !== 'fatal'" class="map-presentation__warning" role="status">
      <span>{{ localization.translate(mapWarningMessageKeys[warning.kind]) }}</span>
      <button
        type="button"
        class="map-presentation__warning-close"
        :aria-label="localization.translate('map.dismissWarning')"
        @click="dismissWarning"
      >
        <span aria-hidden="true">x</span>
      </button>
    </div>

    <FeatureChooser
      v-if="featureChoices && !selectedFeature && selectedFeaturePosition"
      :choices="featureChoices"
      :layers="composition.features"
      :position="selectedFeaturePosition"
      @choose="chooseFeature"
      @close="closeFeaturePopup"
      @highlight="controller?.setHighlight(selectedPane, $event)"
    />
    <p v-if="featureChoices && !selectedFeature" class="visually-hidden" role="status" aria-live="polite">
      {{ localization.translate('feature.choicesAnnounced', { count: featureChoices.length }) }}
    </p>
    <FeaturePopup
      v-if="selectedPopup && selectedFeaturePosition"
      :popup="selectedPopup"
      :position="selectedFeaturePosition"
      :choice-count="featureChoices?.length"
      @close="closeFeaturePopup"
      @back="backToChoices"
      @zoom="zoomToSelectedFeature"
    />
    <p v-if="selectedPopup" class="visually-hidden" role="status" aria-live="polite">
      {{ localization.translate('feature.selected', { title: selectedPopup.title }) }}
    </p>

    <div class="map-presentation__bottom-info">
      <PolarNoDataNote v-if="status === 'ready' && currentProjection === 'globe'" :id="polarNoDataNoteId" />
      <MapAttribution :attributions="attributions" :label="localization.translate('map.attribution')" />
    </div>
  </div>
</template>
