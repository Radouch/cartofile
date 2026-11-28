<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'

import type {
  MapStateStoreV2,
  ResolvedMapCompositionV2,
} from '../configuration/resolveMapState'
import { collectAttributions } from '../maplibre/createConfiguredStyle'
import {
  createViewportController,
  type MapWarning,
  type ViewportController,
} from '../maplibre/viewportController'
import { useLocalization } from '../localization/locale'
import type { FeatureEditor } from '../editing/featureEditor'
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
import FeatureEditingPanel, { type EditingMapView } from './FeatureEditingPanel.vue'
import { mapWarningMessageKeys } from './mapWarning'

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
  editor?: FeatureEditor
  editingRequested?: boolean
  editingError?: string
  onReady: () => void
  onFatal: (error: Error) => void
}>()

const mapContainer = ref<HTMLElement>()
const currentProjection = ref<MapProjection>(props.initialView.projection)
const status = ref<'loading' | 'ready' | 'fatal'>('loading')
const warning = ref<MapWarning>()
const fatalMessage = ref('')
const selectedFeature = ref<FeatureSelectionV1>()
const selectedFeaturePosition = ref<FeatureScreenPositionV1>()
/** Every feature near the last click, when there was more than one. */
const featureChoices = ref<readonly FeatureSelectionV1[]>()
const editingOpen = ref(false)
const editingPanel = ref<InstanceType<typeof FeatureEditingPanel>>()
const narrow = ref(false)
const cameraVersion = ref(0)
// The editor reaches the map through these few calls only.
const editingView: EditingMapView = {
  setEditVisuals: (visuals) => controller?.setEditVisuals(visuals),
  setPlacing: (placing) => controller?.setPlacing(placing),
  setPadding: (padding) => controller?.setPadding(padding),
  showPoint: (coordinates, center, instant) => controller?.showPoint(coordinates, center, instant),
  showBounds: (bounds) => controller?.showBounds(bounds),
  getCenter: () => controller?.getCenter(),
  project: (coordinates) => controller?.project(coordinates),
  offsetPoint: (coordinates, dx, dy) => controller?.offsetPoint(coordinates, dx, dy),
}
const localization = useLocalization()
const polarNoDataNoteId = `map-polar-no-data-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`
const attributions = computed(() => collectAttributions([props.composition]))
const selectedPopup = computed<RenderedFeaturePopupV2 | undefined>(() => {
  const selection = selectedFeature.value
  if (!selection) return undefined
  const layer = props.composition.features.find((candidate) => candidate.id === selection.layerId)
  return layer ? renderFeaturePopup(layer, selection, localization.value.requestedLocale) : undefined
})

let controller: ViewportController | undefined
let resizeObserver: ResizeObserver | undefined

function initializeIfVisible(): void {
  if (controller || !mapContainer.value) return

  const bounds = mapContainer.value.getBoundingClientRect()
  if (bounds.width === 0 || bounds.height === 0) return

  controller = createViewportController({
    container: mapContainer.value,
    initialView: props.initialView,
    interactionMode: props.interactionMode,
    ...(props.clickTolerance === undefined ? {} : { clickTolerance: props.clickTolerance }),
    accessibleName: props.accessibleName,
    locale: localization.value.mapLibreLocale,
    layers: props.composition,
    interactive: true,
    featureInteractive: true,
    ...(props.editor ? { getEditableData: (id: string) => props.editor?.rendered.value.get(id) } : {}),
    callbacks: {
      ...(props.editor ? {
        onMapPoint: (coordinates) => editingPanel.value?.handleMapPoint(coordinates) ?? false,
        onEditMove: (coordinates) => props.editor?.setPosition(coordinates),
        onShapeChange: (vertices, final) => editingPanel.value?.handleShapeChange(vertices, final),
      } : {}),
      onCameraChange() {
        if (editingOpen.value) cameraVersion.value += 1
      },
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
      onFeatureSelect(selection, position) {
        featureChoices.value = undefined
        controller?.setHighlight(undefined)
        selectedFeature.value = selection
        selectedFeaturePosition.value = position
      },
      onFeatureChoices(selections, position) {
        // The editor can only select features it can edit, so only those are offered while it is open.
        const editor = props.editor
        const choices = editingOpen.value && editor
          ? selections.filter(({ layerId, featureId }) =>
              editor.targets.value.some(({ layer, key }) => layer.id === layerId && key === featureId))
          : selections
        selectedFeaturePosition.value = position
        if (choices.length > 1) {
          selectedFeature.value = undefined
          featureChoices.value = choices
        } else if (choices[0]) {
          featureChoices.value = undefined
          selectedFeature.value = choices[0]
        } else {
          closeFeaturePopup(!editingOpen.value)
        }
      },
      onFeatureClear() {
        closeFeaturePopup(!editingOpen.value)
      },
      onFeaturePosition(position) {
        selectedFeaturePosition.value = position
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
  if (status.value !== 'ready' || editingOpen.value || projection === currentProjection.value) return
  controller?.setProjection(projection)
  currentProjection.value = projection
}

function syncPolarNoDataDescription(): void {
  const canvas = mapContainer.value?.querySelector<HTMLElement>('.maplibregl-canvas')
  if (!canvas) return

  if (status.value === 'ready' && currentProjection.value === 'globe') {
    canvas.setAttribute('aria-describedby', polarNoDataNoteId)
  } else {
    canvas.removeAttribute('aria-describedby')
  }
}

function dismissWarning(): void {
  warning.value = undefined
}

function closeFeaturePopup(focus = true): void {
  selectedFeature.value = undefined
  selectedFeaturePosition.value = undefined
  featureChoices.value = undefined
  controller?.setHighlight(undefined)
  if (focus) mapContainer.value?.querySelector<HTMLElement>('.maplibregl-canvas')?.focus()
}

function chooseFeature(selection: FeatureSelectionV1): void {
  selectedFeature.value = selection
  // The popup keeps the chosen feature glowing, so it is clear which one it is about. The editor draws its own.
  controller?.setHighlight(editingOpen.value ? undefined : selection.geometry)
}

function backToChoices(): void {
  selectedFeature.value = undefined
}

function zoomToSelectedFeature(): void {
  if (!selectedFeature.value) return
  controller?.zoomToFeature(selectedFeature.value)
}

watch(editingOpen, () => {
  // The editor offers only the features it can edit, so a list from before is out of date.
  if (featureChoices.value && !selectedFeature.value) closeFeaturePopup(false)
  else featureChoices.value = undefined
  controller?.setHighlight(undefined)
})

watch(() => props.editor?.rendered.value, () => {
  controller?.refreshEditableData()
  // The editor keeps its own selection, so only a visible popup needs closing when the data changes.
  if (!editingOpen.value) closeFeaturePopup(false)
})

watch(
  () => props.composition,
  (nextComposition) => {
    controller?.setComposition(nextComposition)
    if (!nextComposition.features.some((layer) => layer.id === selectedFeature.value?.layerId)) {
      closeFeaturePopup(!editingOpen.value)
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
    // Matches the container query that turns panels into bottom sheets.
    narrow.value = (mapContainer.value?.clientWidth ?? 0) <= 600
  })

  if (mapContainer.value) resizeObserver.observe(mapContainer.value)
  initializeIfVisible()
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  controller?.dispose()
})
</script>

<template>
  <div
    class="map-presentation map-presentation--single"
    :class="{
      'map-presentation--polar': status === 'ready' && currentProjection === 'globe',
      'map-presentation--editing': editingOpen,
      'map-presentation--editing-draft': editingOpen && !!editor?.draft.value,
    }"
    :aria-busy="status === 'loading'"
  >
    <div ref="mapContainer" class="map-presentation__map"></div>

    <MapLayerPanel
      :layers="layers"
      :feature-layers="featureLayers"
      :composition="composition"
      :state-store="stateStore"
      :disabled="status !== 'ready'"
    />

    <MapNavigationControls
      :status="status"
      :projection-switcher="projectionSwitcher && !editingOpen"
      :projection="currentProjection"
      @zoom-in="zoomIn"
      @zoom-out="zoomOut"
      @update:projection="setProjection"
    />

    <FeatureEditingPanel
      v-if="status === 'ready' && currentProjection === 'mercator' && editor"
      ref="editingPanel"
      :editor="editor"
      :visible-layers="composition.features"
      :selection="selectedFeature"
      :narrow="narrow"
      :view="editingView"
      :camera-version="cameraVersion"
      @visibility="editingOpen = $event"
      @clear-selection="closeFeaturePopup(false)"
    />
    <p
      v-else-if="status === 'ready' && editingRequested"
      class="map-editing__unavailable"
      role="status"
    >
      {{ localization.translate(editor ? 'editing.requires2D' : 'editing.unavailable') }}
      {{ editingError }}
    </p>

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
      @close="closeFeaturePopup(!editingOpen)"
      @highlight="controller?.setHighlight($event)"
    />
    <p v-if="featureChoices && !selectedFeature" class="visually-hidden" role="status" aria-live="polite">
      {{ localization.translate('feature.choicesAnnounced', { count: featureChoices.length }) }}
    </p>
    <FeaturePopup
      v-if="!editingOpen && selectedPopup && selectedFeaturePosition"
      :popup="selectedPopup"
      :position="selectedFeaturePosition"
      :choice-count="featureChoices?.length"
      @close="closeFeaturePopup"
      @back="backToChoices"
      @zoom="zoomToSelectedFeature"
    />
    <p v-if="!editingOpen && selectedPopup" class="visually-hidden" role="status" aria-live="polite">
      {{ localization.translate('feature.selected', { title: selectedPopup.title }) }}
    </p>

    <div class="map-presentation__bottom-info">
      <PolarNoDataNote v-if="status === 'ready' && currentProjection === 'globe'" :id="polarNoDataNoteId" />
      <MapAttribution :attributions="attributions" :label="localization.translate('map.attribution')" />
    </div>
  </div>
</template>
