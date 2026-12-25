<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'

import type {
  MapStateStoreV2,
  ResolvedMapCompositionV2,
} from '../configuration/resolveMapState'
import { findEditTarget, type FeatureEditor } from '../editing/featureEditor'
import { renderFeaturePopup, type RenderedFeaturePopupV2 } from '../featurePopup'
import { useLocalization } from '../localization/locale'
import { collectAttributions } from '../maplibre/createConfiguredStyle'
import { createSwipeController, type SwipeController } from '../maplibre/swipeController'
import type { MapWarning } from '../maplibre/viewportController'
import { writeMapUrl } from '../mapUrl'
import type {
  FeatureScreenPositionV1,
  FeatureSelectionV1,
  InitialView,
  MapProjection,
  ResolvedFeatureLayerV2,
  ResolvedMapLayerV2,
} from '../types'
import type { Place } from '../search'
import SearchPanel from './SearchPanel.vue'
import type { WidgetsConfigV3 } from '../types'
import MeasurementPanel from './MeasurementPanel.vue'
import FeatureChooser from './FeatureChooser.vue'
import FeatureEditingPanel, { type EditingMapView } from './FeatureEditingPanel.vue'
import FeaturePopup from './FeaturePopup.vue'
import ProposalAddControl from './ProposalAddControl.vue'
import MapAttribution from './MapAttribution.vue'
import MapLayerPanel from './MapLayerPanel.vue'
import MapNavigationControls from './MapNavigationControls.vue'
import PolarNoDataNote from './PolarNoDataNote.vue'
import SwipeDivider from './SwipeDivider.vue'
import SwipeWidgetPanel from './SwipeWidgetPanel.vue'
import { mapWarningMessageKeys } from './mapWarning'

const props = withDefaults(defineProps<{
  initialView: InitialView
  homeView?: InitialView
  allowLayerReorder?: boolean
  syncUrl?: boolean
  keepInitialView?: boolean
  linkedFeature?: FeatureSelectionV1
  interactionMode: 'direct' | 'cooperative'
  /** Pixels around a click or tap that count as hitting a feature. */
  clickTolerance?: number
  search?: WidgetsConfigV3['search']
  measurement?: WidgetsConfigV3['measurement']
  graticule?: WidgetsConfigV3['graticule']
  /** The state of the grid in a shared link. */
  linkedGrid?: boolean | undefined
  swipeChoices?: import('../types').SwipeLayerChoices
  compactBreakpoint?: number
  desktopLayerControl?: import('../types').PresentationProfileV3['desktopLayerControl']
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
}>(), { linkedGrid: undefined })

const presentation = ref<HTMLElement>()
const primaryContainer = ref<HTMLElement>()
const secondaryContainer = ref<HTMLElement>()
const navigationControls = ref<InstanceType<typeof MapNavigationControls>>()
const currentProjection = ref<MapProjection>(props.initialView.projection)
const status = ref<'loading' | 'ready' | 'fatal'>('loading')
const warning = ref<MapWarning>()
const fatalMessage = ref('')
const polarNoteDismissed = ref(false)
const showPolarNote = computed(() =>
  status.value === 'ready' && currentProjection.value === 'globe' && !polarNoteDismissed.value,
)
const selectedFeature = ref<FeatureSelectionV1>()
const selectedFeaturePosition = ref<FeatureScreenPositionV1>()
const selectedPane = ref<'left' | 'right'>('left')
/** Every feature near the last click, when there was more than one. */
const featureChoices = ref<readonly FeatureSelectionV1[]>()
const measuring = ref(false)
const measurementPanel = ref<InstanceType<typeof MeasurementPanel>>()
const gridByDefault = computed(() => typeof props.graticule === 'object' && props.graticule.initiallyVisible)
const gridVisible = ref(props.linkedGrid ?? gridByDefault.value)
const editingOpen = ref(false)
const editingPanel = ref<InstanceType<typeof FeatureEditingPanel>>()
const proposalAdd = ref<InstanceType<typeof ProposalAddControl>>()
const contextualEditor = computed(() => props.editor?.contextual === true)
let editEntry: 'popup' | 'add' | undefined
const mapWidth = ref(0)
const defaultCompactBreakpoint = 600
// Keep the editor at the threshold used by its CSS. The profile only changes layers and details.
const narrow = computed(() => mapWidth.value > 0 && mapWidth.value <= defaultCompactBreakpoint)
const compactPresentation = computed(() =>
  mapWidth.value > 0 && mapWidth.value <= (props.compactBreakpoint ?? defaultCompactBreakpoint),
)
const useLayerSheet = computed(() => compactPresentation.value || props.desktopLayerControl === 'button')
const cameraVersion = ref(0)
const swipePanelOpen = ref(false)

const localization = useLocalization()
const instanceId = useId().replace(/[^A-Za-z0-9_-]/g, '')
const polarNoDataNoteId = `map-polar-no-data-${instanceId}`
const swipePanelId = `map-swipe-panel-${instanceId}`

const swipe = computed(() => props.composition.swipe)
const swipeEnabled = computed(() => Boolean(swipe.value?.enabled))
const swipeActive = computed(() => Boolean(swipe.value?.enabled && swipe.value.active))
const swipeAllowLayerSelection = computed(() => Boolean(swipe.value?.allowLayerSelection))
const dividerPosition = computed({
  get: () => swipe.value?.position ?? 50,
  set: (value: number) => {
    if (swipeEnabled.value) props.stateStore.setSwipePosition(value)
  },
})
const canStartContextualEdit = computed(() =>
  contextualEditor.value && status.value === 'ready' && currentProjection.value === 'mercator' &&
  !measuring.value && !editingOpen.value,
)
const canEditSelection = computed(() => {
  const selection = selectedFeature.value
  return canStartContextualEdit.value && !!selection && !!props.editor && !!findEditTarget(props.editor.targets.value, selection)
})
const secondaryClip = computed(() => `inset(0 0 0 ${dividerPosition.value}%)`)
const secondaryInteractive = computed(
  () => swipeActive.value && !editingOpen.value && !measuring.value && (swipe.value?.right.features.length ?? 0) > 0,
)
const attributions = computed(() =>
  swipeActive.value && swipe.value
    ? collectAttributions([swipe.value.left, swipe.value.right])
    : collectAttributions([props.composition]),
)
const visibleFeatureLayers = computed<readonly ResolvedFeatureLayerV2[]>(() => {
  if (!swipeActive.value || !swipe.value) return props.composition.features
  const byId = new Map<string, ResolvedFeatureLayerV2>()
  for (const layer of swipe.value.left.features) byId.set(layer.id, layer)
  for (const layer of swipe.value.right.features) byId.set(layer.id, layer)
  return [...byId.values()]
})
const selectedPopup = computed<RenderedFeaturePopupV2 | undefined>(() => {
  const selection = selectedFeature.value
  if (!selection) return undefined
  const paneFeatures =
    swipeActive.value && swipe.value
      ? (selectedPane.value === 'right' ? swipe.value.right.features : swipe.value.left.features)
      : props.composition.features
  const layer = paneFeatures.find((candidate) => candidate.id === selection.layerId)
  // A MapLibre hit is a snapshot. An open popup must read the editor's
  // current feature, including properties just confirmed by the server.
  const current = props.editor && findEditTarget(props.editor.targets.value, selection)?.feature
  const popupSelection = current ? { ...selection, properties: current.properties ?? {} } : selection
  return layer ? renderFeaturePopup(layer, popupSelection, localization.value.requestedLocale) : undefined
})

// The editor reaches the map through these few calls only.
const editingView: EditingMapView = {
  setEditVisuals: (visuals) => controller?.setEditVisuals(visuals),
  // The editor is created again after a change of projection, also in the middle of a measurement.
  setPlacing: (placing) => controller?.setPlacing(placing || measuring.value),
  setPadding: (padding) => controller?.setPadding(padding),
  showPoint: (coordinates, center, instant) => controller?.showPoint(coordinates, center, instant),
  showBounds: (bounds) => controller?.showBounds(bounds),
  getCenter: () => controller?.getCenter(),
  project: (coordinates) => controller?.project(coordinates),
  offsetPoint: (coordinates, dx, dy) => controller?.offsetPoint(coordinates, dx, dy),
}

let controller: SwipeController | undefined
let resizeObserver: ResizeObserver | undefined
let addressTimer: number | undefined

function scheduleAddressUpdate(): void {
  if (!props.syncUrl || status.value !== 'ready') return
  window.clearTimeout(addressTimer)
  addressTimer = window.setTimeout(() => {
    const camera = controller?.getCamera()
    if (!camera || status.value !== 'ready') return
    const { baseId, overlayIds, featureIds } = props.composition.mapState
    const selection = editingOpen.value ? undefined : selectedFeature.value
    const current = new URL(window.location.href)
    const next = writeMapUrl(current, {
      view: { center: camera.center, zoom: camera.zoom, projection: currentProjection.value },
      layers: { base: baseId, overlays: [...overlayIds], features: [...featureIds] },
      feature: selection?.linkId
        ? { layerId: selection.layerId, id: selection.linkId, anchor: selection.anchor }
        : undefined,
      grid: props.graticule && gridVisible.value !== gridByDefault.value ? gridVisible.value : undefined,
    })
    if (next.href !== current.href) window.history.replaceState(window.history.state, '', next)
  }, 120)
}

watch([selectedFeature, currentProjection, () => props.composition.mapState, editingOpen, gridVisible], scheduleAddressUpdate)
watch(gridVisible, (visible) => controller?.setGraticule(visible))


function initializeIfVisible(): void {
  if (controller || !primaryContainer.value) return

  const bounds = primaryContainer.value.getBoundingClientRect()
  if (bounds.width === 0 || bounds.height === 0) return

  const initialSwipe = swipeActive.value && swipe.value && secondaryContainer.value ? swipe.value : undefined

  controller = createSwipeController({
    primaryContainer: primaryContainer.value,
    ...(initialSwipe && secondaryContainer.value
      ? {
          secondaryContainer: secondaryContainer.value,
          secondaryLayers: initialSwipe.right,
        }
      : {}),
    initialView: props.initialView,
    interactionMode: props.interactionMode,
    ...(props.clickTolerance === undefined ? {} : { clickTolerance: props.clickTolerance }),
    ...(props.graticule ? { graticule: gridVisible.value } : {}),
    accessibleName: props.accessibleName,
    locale: localization.value.mapLibreLocale,
    primaryLayers: initialSwipe ? initialSwipe.left : props.composition,
    primaryFeatureInteractive: true,
    secondaryFeatureInteractive: true,
    ...(props.editor ? { getEditableData: (id: string) => props.editor?.rendered.value.get(id) } : {}),
    callbacks: {
      onMapPoint(coordinates) {
        if (measurementPanel.value?.handleMapPoint(coordinates)) return true
        return editingPanel.value?.handleMapPoint(coordinates) ?? false
      },
      onMapPointer: (coordinates) => measurementPanel.value?.setPointer(coordinates),
      ...(props.editor
        ? {
            onEditMove: (coordinates) => props.editor?.setPosition(coordinates),
            onShapeChange: (vertices, final) => editingPanel.value?.handleShapeChange(vertices, final),
          }
        : {}),
      onCameraChange() {
        if (editingOpen.value) cameraVersion.value += 1
        scheduleAddressUpdate()
      },
      onReady() {
        status.value = 'ready'
        void nextTick(() => {
          const linked = props.linkedFeature
          if (linked && !selectedFeature.value) {
            if (props.keepInitialView) controller?.selectFeature(linked)
            else controller?.zoomToFeature('left', linked, true, props.search?.pointZoom)
          }
          scheduleAddressUpdate()
        })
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
        const editor = props.editor
        const choices =
          editingOpen.value && editor
            ? selections.filter((candidate) => findEditTarget(editor.targets.value, candidate))
            : selections
        clearChoices()
        selectedPane.value = pane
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
      onFeaturePosition(pane, position) {
        if (selectedPane.value === pane) selectedFeaturePosition.value = position
      },
      onFeatureResolve(pane, selection, resolved) {
        if (selectedPane.value === pane && selectedFeature.value === selection) selectedFeature.value = resolved
      },
    },
  })
  syncPolarNoDataDescription()
}

function setMeasuring(active: boolean) {
  measuring.value = active
  controller?.setPlacing(active)
  if (!active) return
  closeFeaturePopup(false)
  swipePanelOpen.value = false
}

function restoreExtent() {
  if (status.value !== 'ready' || (editingOpen.value && !contextualEditor.value)) return
  if (!editingOpen.value) closeFeaturePopup(false)
  controller?.restoreExtent(props.homeView ?? props.initialView)
}

function resetMap() {
  if (status.value !== 'ready' || editingOpen.value || measuring.value) return
  swipePanelOpen.value = false
  props.stateStore.reset()
  gridVisible.value = gridByDefault.value
  setProjection((props.homeView ?? props.initialView).projection)
  restoreExtent()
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

function toggleSwipe(): void {
  if (!swipeEnabled.value || status.value !== 'ready' || (contextualEditor.value && editingOpen.value)) return
  if (!swipeActive.value) {
    props.stateStore.setSwipeActive(true)
    if (swipeAllowLayerSelection.value) {
      swipePanelOpen.value = true
    }
    return
  }

  if (!swipeAllowLayerSelection.value) {
    props.stateStore.setSwipeActive(false)
    return
  }

  swipePanelOpen.value = !swipePanelOpen.value
}

function collapseSwipePanel(): void {
  if (!swipePanelOpen.value) return
  swipePanelOpen.value = false
  void nextTick(() => navigationControls.value?.focusSwipeButton())
}

function turnOffSwipe(): void {
  swipePanelOpen.value = false
  if (swipeActive.value) {
    props.stateStore.setSwipeActive(false)
  }
  void nextTick(() => navigationControls.value?.focusSwipeButton())
}

function syncPolarNoDataDescription(): void {
  const described = showPolarNote.value ? polarNoDataNoteId : undefined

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

function dismissPolarNote(): void {
  polarNoteDismissed.value = true
  primaryContainer.value?.querySelector<HTMLElement>('.maplibregl-canvas')?.focus()
}

function dismissWarning(): void {
  warning.value = undefined
}

function clearChoices(): void {
  if (featureChoices.value) controller?.setHighlight(selectedPane.value, undefined)
  featureChoices.value = undefined
}

function closeFeaturePopup(focus = true): void {
  clearChoices()
  selectedFeature.value = undefined
  selectedFeaturePosition.value = undefined
  if (focus) {
    const container =
      swipeActive.value && selectedPane.value === 'right'
        ? secondaryContainer.value
        : primaryContainer.value
    container?.querySelector<HTMLElement>('.maplibregl-canvas')?.focus()
  }
}

function showSearchPlace({ point: [lng, lat], bounds }: Place) {
  closeFeaturePopup(false)
  controller?.showBounds(bounds ?? [lng, lat, lng, lat], true)
}

async function showSearchFeature(selection: FeatureSelectionV1) {
  props.stateStore.setFeatureVisible(selection.layerId, true)
  await nextTick()
  // Recenter without opening a feature popup over an active measurement.
  controller?.zoomToFeature('left', selection, !measuring.value, props.search?.pointZoom)
}

function chooseFeature(selection: FeatureSelectionV1): void {
  selectedFeature.value = selection
  // The selection has its own persistent mark, separate from the chooser/editor hint.
  controller?.setHighlight(selectedPane.value, undefined)
}

function backToChoices(): void {
  selectedFeature.value = undefined
}

function zoomToSelectedFeature(): void {
  if (!selectedFeature.value) return
  controller?.zoomToFeature(selectedPane.value, selectedFeature.value)
}

function startContextualUpdate(): void {
  if (!canEditSelection.value || !selectedFeature.value) return
  if (editingPanel.value?.beginContextualUpdate(selectedFeature.value)) editEntry = 'popup'
}

function startContextualDelete(): void {
  if (props.editor?.intent !== 'local' || !canEditSelection.value || !selectedFeature.value) return
  if (editingPanel.value?.beginContextualUpdate(selectedFeature.value, 'delete')) editEntry = 'popup'
}

function startContextualCreate(addition: FeatureEditor['additions'][number]): void {
  if (!canStartContextualEdit.value || !editingPanel.value?.beginContextualCreate(addition)) return
  editEntry = 'add'
  closeFeaturePopup(false)
}

function finishContextualEdit(): void {
  if (editEntry === 'add') void nextTick(() => proposalAdd.value?.focus())
  editEntry = undefined
}

watch([selectedFeature, selectedPane, editingOpen], ([selection, pane, editing]) => {
  controller?.setSelectionHighlight('left', !editing && pane === 'left' ? selection : undefined)
  controller?.setSelectionHighlight('right', !editing && pane === 'right' ? selection : undefined)
}, { flush: 'post' })

watch(editingOpen, (open) => {
  // Keep the comparison visible. During a proposal both halves route clicks to the
  // primary viewport, and its settings panel must not cover the editing form.
  if (open && contextualEditor.value) swipePanelOpen.value = false
  // The editor offers only the features it can edit, so a list from before is out of date.
  if (featureChoices.value && !selectedFeature.value) closeFeaturePopup(false)
  else featureChoices.value = undefined
  controller?.setHighlight('left', undefined)
  controller?.setHighlight('right', undefined)
})

watch(
  () => props.editor?.rendered.value,
  () => {
    controller?.refreshEditableData()
    // The editor keeps its own selection, so only a visible popup needs closing when the data changes.
    if (!editingOpen.value) closeFeaturePopup(false)
  },
)

watch(
  swipeActive,
  (isActive) => {
    if (!isActive) {
      swipePanelOpen.value = false
      if (selectedPane.value === 'right') closeFeaturePopup(false)
      controller?.detachSecondary()
    }
  },
)

watch(
  [swipeActive, secondaryContainer],
  ([isActive, container]) => {
    if (!isActive || !container || !controller || !swipe.value) return
    controller.attachSecondary(container, swipe.value.right, true)
    syncPolarNoDataDescription()
  },
  { flush: 'post' },
)

function samePaneComposition(
  previous: {
    readonly layers: readonly ResolvedMapLayerV2[]
    readonly features: readonly ResolvedFeatureLayerV2[]
    readonly effectiveOpacityByLayerId: Readonly<Record<string, number>>
  } | undefined,
  next: {
    readonly layers: readonly ResolvedMapLayerV2[]
    readonly features: readonly ResolvedFeatureLayerV2[]
    readonly effectiveOpacityByLayerId: Readonly<Record<string, number>>
  } | undefined,
): boolean {
  if (!previous || !next) return previous === next
  if (
    previous.layers.length !== next.layers.length ||
    !previous.layers.every((layer, index) => layer.id === next.layers[index]?.id)
  ) {
    return false
  }
  if (
    previous.features.length !== next.features.length ||
    !previous.features.every((layer, index) => layer.id === next.features[index]?.id)
  ) {
    return false
  }
  const previousOpacityKeys = Object.keys(previous.effectiveOpacityByLayerId)
  const nextOpacityKeys = Object.keys(next.effectiveOpacityByLayerId)
  if (previousOpacityKeys.length !== nextOpacityKeys.length) return false
  return previousOpacityKeys.every(
    (key) => previous.effectiveOpacityByLayerId[key] === next.effectiveOpacityByLayerId[key],
  )
}

watch(
  () => props.composition,
  (nextComposition, previousComposition) => {
    const nextPrimary = nextComposition.swipe?.active ? nextComposition.swipe.left : nextComposition
    const previousPrimary = previousComposition?.swipe?.active
      ? previousComposition.swipe.left
      : previousComposition
    const primaryChanged = !samePaneComposition(previousPrimary, nextPrimary)

    const nextSecondary = nextComposition.swipe?.active ? nextComposition.swipe.right : undefined
    const previousSecondary = previousComposition?.swipe?.active
      ? previousComposition.swipe.right
      : undefined
    const secondaryChanged =
      nextSecondary !== undefined &&
      previousSecondary !== undefined &&
      !samePaneComposition(previousSecondary, nextSecondary)

    if (primaryChanged || secondaryChanged) {
      controller?.setComposition(
        primaryChanged ? nextPrimary : undefined,
        secondaryChanged ? nextSecondary : undefined,
      )
    }

    const activePaneFeatures =
      nextComposition.swipe?.active
        ? selectedPane.value === 'right'
          ? nextComposition.swipe.right.features
          : nextComposition.swipe.left.features
        : nextComposition.features

    if (
      selectedFeature.value &&
      !activePaneFeatures.some((layer) => layer.id === selectedFeature.value?.layerId)
    ) {
      closeFeaturePopup(!editingOpen.value)
    }
  },
)

watch(
  showPolarNote,
  () => syncPolarNoDataDescription(),
  { flush: 'post' },
)

onMounted(() => {
  function measureMap(): void {
    mapWidth.value = primaryContainer.value?.clientWidth ?? 0
  }

  resizeObserver = new ResizeObserver(() => {
    measureMap()
    initializeIfVisible()
    controller?.resize()
  })

  if (primaryContainer.value) resizeObserver.observe(primaryContainer.value)
  measureMap()
  initializeIfVisible()
})

onBeforeUnmount(() => {
  window.clearTimeout(addressTimer)
  resizeObserver?.disconnect()
  controller?.dispose()
  controller = undefined
})
</script>

<template>
  <div
    ref="presentation"
    class="map-presentation"
    :class="{
      'map-presentation--layer-sheet': useLayerSheet,
      'map-presentation--editor-control': !contextualEditor && (editingRequested || !!editor),
      'map-presentation--proposals': contextualEditor,
      'map-presentation--single': !swipeActive,
      'map-presentation--swipe': swipeActive,
      'map-presentation--polar': showPolarNote,
      'map-presentation--editing': editingOpen,
      'map-presentation--editing-draft': editingOpen && !!editor?.draft.value,
    }"
    :aria-busy="status === 'loading'"
  >
    <div
      ref="primaryContainer"
      class="map-presentation__map"
      :class="{ 'map-presentation__map--left': swipeActive }"
      @keydown.enter="measurementPanel?.finish()"
    ></div>

    <div
      v-if="swipeActive"
      class="map-presentation__secondary-clip"
      :class="{ 'map-presentation__secondary-clip--interactive': secondaryInteractive }"
      :style="{ clipPath: secondaryClip }"
      :aria-hidden="secondaryInteractive ? undefined : 'true'"
      :inert="!secondaryInteractive"
    >
      <div ref="secondaryContainer" class="map-presentation__map map-presentation__map--right"></div>
    </div>

    <SwipeDivider
      v-if="swipeActive"
      v-model="dividerPosition"
      :disabled="status !== 'ready'"
      :left-label="swipe?.left.label"
      :right-label="swipe?.right.label"
    />

    <SearchPanel
      v-if="search && status === 'ready' && !editingOpen"
      :layers="featureLayers"
      :edited="editor?.rendered.value"
      :endpoint="search.photonEndpoint"
      @feature="showSearchFeature"
      @place="showSearchPlace"
    />

    <MapLayerPanel
      :allow-reorder="allowLayerReorder"
      :can-reset="!editingOpen && !measuring && status === 'ready'"
      @reset-map="resetMap"
      :layers="layers"
      :feature-layers="featureLayers"
      :composition="composition"
      :state-store="stateStore"
      :disabled="status !== 'ready'"
    />

    <MapNavigationControls
      ref="navigationControls"
      :target="presentation"
      :home-enabled="contextualEditor || !editingOpen"
      :tools-disabled="contextualEditor && editingOpen"
      @home="restoreExtent"
      :status="status"
      :projection-switcher="projectionSwitcher && (contextualEditor || !editingOpen)"
      :projection="currentProjection"
      :swipe-enabled="swipeEnabled"
      :swipe-active="swipeActive"
      :swipe-panel-open="swipePanelOpen"
      :swipe-panel-id="swipePanelId"
      :swipe-allow-layer-selection="swipeAllowLayerSelection"
      @zoom-in="zoomIn"
      @zoom-out="zoomOut"
      @update:projection="setProjection"
      @toggle-swipe="toggleSwipe"
    >
      <MeasurementPanel
        v-if="measurement && status === 'ready' && (contextualEditor || !editingOpen)"
        :disabled="editingOpen"
        :covered="swipePanelOpen"
        ref="measurementPanel"
        :tools="typeof measurement === 'object' ? measurement.tools : undefined"
        :get-center="editingView.getCenter"
        :project="editingView.project"
        @active="setMeasuring"
        @uncover="swipePanelOpen = false"
        @draw="controller?.setMeasurement($event)"
        @go="controller?.showPoint($event, true)"
      />
      <button
        v-if="graticule"
        type="button"
        class="map-swipe-toggle map-tool-toggle"
        :class="{ 'is-active': gridVisible }"
        data-map-graticule
        :title="localization.translate('graticule.title')"
        :aria-pressed="gridVisible"
        :disabled="status !== 'ready'"
        @click="gridVisible = !gridVisible"
      >
        <svg class="map-swipe-toggle__icon map-measure__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3c3.3 2.6 4.5 5.6 4.5 9s-1.2 6.4-4.5 9c-3.3-2.6-4.5-5.6-4.5-9s1.2-6.4 4.5-9M4.6 7.5h14.8M4.6 16.5h14.8" />
        </svg>
        <span>{{ localization.translate('graticule.button') }}</span>
      </button>
      <ProposalAddControl
        v-if="contextualEditor && editor && status === 'ready' && currentProjection === 'mercator'"
        ref="proposalAdd"
        :additions="editor.additions"
        :direct="editor.intent !== 'proposal'"
        :disabled="!canStartContextualEdit"
        @open="swipePanelOpen = false"
        @choose="startContextualCreate"
      />
    </MapNavigationControls>

    <!-- On narrow maps it marks the place that the button for the center of the map adds. -->
    <div v-if="measuring && !swipePanelOpen && measurementPanel?.mode !== 'position'" class="map-measure-cross" aria-hidden="true"></div>

    <SwipeWidgetPanel
      :choices="swipeChoices"
      v-if="swipeActive && swipeAllowLayerSelection && swipePanelOpen"
      :id="swipePanelId"
      :layers="layers"
      :feature-layers="featureLayers"
      :composition="composition"
      :state-store="stateStore"
      :disabled="status !== 'ready'"
      @collapse="collapseSwipePanel"
      @turn-off="turnOffSwipe"
    />

    <FeatureEditingPanel
      v-if="status === 'ready' && currentProjection === 'mercator' && editor"
      ref="editingPanel"
      :editor="editor"
      :visible-layers="visibleFeatureLayers"
      :selection="selectedFeature"
      :contextual="contextualEditor"
      :narrow="narrow"
      :view="editingView"
      :camera-version="cameraVersion"
      @visibility="editingOpen = $event"
      @clear-selection="closeFeaturePopup(false)"
      @contextual-end="finishContextualEdit"
    />
    <p
      v-else-if="status === 'ready' && editingRequested && !contextualEditor"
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
      :layers="visibleFeatureLayers"
      :position="selectedFeaturePosition"
      @choose="chooseFeature"
      @close="closeFeaturePopup(!editingOpen)"
      @highlight="controller?.setHighlight(selectedPane, $event)"
    />
    <p v-if="featureChoices && !selectedFeature" class="visually-hidden" role="status" aria-live="polite">
      {{ localization.translate('feature.choicesAnnounced', { count: featureChoices.length }) }}
    </p>
    <FeaturePopup
      v-if="!editingOpen && selectedPopup && selectedFeaturePosition"
      :popup="selectedPopup"
      :compact="compactPresentation"
      :position="selectedFeaturePosition"
      :choice-count="featureChoices?.length"
      :edit-action="canEditSelection ? (editor?.intent === 'proposal' ? 'suggest' : 'edit') : undefined"
      :can-delete="canEditSelection && editor?.intent === 'local'"
      @edit-feature="startContextualUpdate"
      @delete-feature="startContextualDelete"
      @close="closeFeaturePopup"
      @back="backToChoices"
      @zoom="zoomToSelectedFeature"
    />
    <p v-if="!editingOpen && selectedPopup" class="visually-hidden" role="status" aria-live="polite">
      {{ localization.translate('feature.selected', { title: selectedPopup.title }) }}
    </p>

    <div class="map-presentation__bottom-info">
      <PolarNoDataNote v-if="showPolarNote" :id="polarNoDataNoteId" @dismiss="dismissPolarNote" />
      <MapAttribution :attributions="attributions" :label="localization.translate('map.attribution')" />
    </div>
  </div>
</template>
