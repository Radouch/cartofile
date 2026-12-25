<script setup lang="ts">
import { onBeforeUnmount, onMounted, provide, ref, shallowRef } from 'vue'

import { loadFeatureEditor, type FeatureEditor } from '../editing/featureEditor'
import type { EditingEvent, EditingIntegration } from '../editing/types'
import {
  loadPresentationProfile,
  ProfileConfigurationError,
} from '../configuration/loadPresentationProfile'
import { loadMapDefinition } from '../configuration/loadMapDefinition'
import {
  loadFeatureDefinition,
  resolveFeatureDefinitionLocale,
} from '../configuration/loadFeatureDefinition'
import { resolveLocalizedLayers } from '../localization/configuration'
import {
  createRuntimeLocalization,
  getBrowserLocale,
  loadRuntimeLocalization,
  localizationKey,
  type RuntimeLocalization,
  type UiMessageKey,
} from '../localization/locale'
import {
  createMapState,
  type MapStateStoreV2,
  type ResolvedMapCompositionV2,
} from '../configuration/resolveMapState'
import { readMapUrl, restoreLinkedFeature } from '../mapUrl'
import type {
  FeatureSelectionV1,
  InitialView,
  MapDefinitionV2,
  PresentationProfileV3,
  ResolvedFeatureDefinitionV2,
  ResolvedFeatureLayerV2,
  ResolvedMapLayerV2,
} from '../types'
import InteractiveMap from './InteractiveMap.vue'

const props = defineProps<{
  mapDefinitionResource: string
  profileResource: string
  featureDefinitionResource?: string
  accessibleName?: string
  editingIntegration?: EditingIntegration
  syncUrl: boolean
  onEditingEvent: (event: EditingEvent) => void
  onEditorReady?: (editor: { markChangesSaved(): void }) => void
  onReady: () => void
  onFatal: (error: Error) => void
}>()

const profile = ref<PresentationProfileV3>()
const initialView = ref<InitialView>()
const linkedFeature = shallowRef<FeatureSelectionV1>()
const linkedGrid = ref<boolean>()
let keepInitialView = false
const mapDefinition = ref<MapDefinitionV2>()
const layers = ref<readonly ResolvedMapLayerV2[]>([])
const featureDefinition = ref<ResolvedFeatureDefinitionV2>()
const featureLayers = ref<readonly ResolvedFeatureLayerV2[]>([])
const mapState = ref<MapStateStoreV2>()
const composition = ref<ResolvedMapCompositionV2>()
const errorMessage = ref('')
const editor = shallowRef<FeatureEditor>()
const editingError = ref('')
const abortController = new AbortController()
const browserLocale = getBrowserLocale()
const localization = ref<RuntimeLocalization>(createRuntimeLocalization(browserLocale))
let unsubscribeFromState: (() => void) | undefined

provide(localizationKey, localization)

const runtimeAccessibleName = () =>
  props.accessibleName ?? localization.value.translate('map.interactive')

function translate(key: UiMessageKey): string {
  return localization.value.translate(key)
}

onMounted(async () => {
  try {
    const [loadedDefinition, loadedProfile, loadedFeatureDefinition] = await Promise.all([
      loadMapDefinition(props.mapDefinitionResource, { signal: abortController.signal }),
      loadPresentationProfile(props.profileResource, { signal: abortController.signal }),
      props.featureDefinitionResource
        ? loadFeatureDefinition(props.featureDefinitionResource, { signal: abortController.signal })
        : Promise.resolve(undefined),
    ])
    if (abortController.signal.aborted) return

    const profileResource = new URL(props.profileResource, document.baseURI).href
    const requestedLocale = loadedProfile.locale ?? browserLocale
    localization.value = await loadRuntimeLocalization(requestedLocale)
    if (abortController.signal.aborted) return
    const localizedFeatureDefinition = loadedFeatureDefinition
      ? resolveFeatureDefinitionLocale(loadedFeatureDefinition, requestedLocale)
      : undefined
    const resolvedLayers = resolveLocalizedLayers(loadedDefinition.layers, requestedLocale)
    const state = createMapState(
      loadedDefinition,
      loadedProfile,
      profileResource,
      requestedLocale,
      localizedFeatureDefinition,
    )
    const urlState = props.syncUrl ? readMapUrl(new URL(window.location.href)) : {}
    linkedGrid.value = urlState.grid
    initialView.value = urlState.view ?? loadedProfile.initialView
    // A shared view takes precedence, including a URL saved with no selected feature.
    const profileFeature = urlState.view || urlState.layers || urlState.feature
      ? undefined
      : loadedProfile.initialFeature
    const featureRef = urlState.feature ?? profileFeature
    keepInitialView = Boolean(urlState.view || profileFeature)
    if (urlState.layers) {
      const { base, overlays, features } = urlState.layers
      if (resolvedLayers.some((layer) => layer.role === 'base' && layer.id === base)) state.setBase(base)
      state.setVisibleOverlays([...new Set(overlays)].filter((id) =>
        resolvedLayers.some((layer) => layer.role === 'overlay' && layer.id === id)))
      for (const layer of localizedFeatureDefinition?.layers ?? []) {
        state.setFeatureVisible(layer.id, features.includes(layer.id))
      }
    }
    if (featureRef && localizedFeatureDefinition) {
      try {
        linkedFeature.value = await restoreLinkedFeature(
          localizedFeatureDefinition.layers,
          featureRef,
          AbortSignal.any([abortController.signal, AbortSignal.timeout(6000)]),
        )
      } catch {
        // An unavailable or stale feature reference must not prevent the map from opening.
      }
      if (abortController.signal.aborted) return
      if (linkedFeature.value) state.setFeatureVisible(linkedFeature.value.layerId, true)
    }
    if (loadedProfile.editing?.enabled && props.editingIntegration) {
      const layerIds = new Set(loadedProfile.editing.featureLayers)
      try {
        editor.value = await loadFeatureEditor(
          localizedFeatureDefinition?.layers.filter((layer) => layerIds.has(layer.id)) ?? [],
          props.editingIntegration,
          abortController.signal,
          props.onEditingEvent,
        )
        props.onEditorReady?.(editor.value)
      } catch (error) {
        editingError.value = error instanceof Error ? error.message : String(error)
      }
      if (abortController.signal.aborted) return
    }

    mapDefinition.value = loadedDefinition
    layers.value = resolvedLayers
    featureDefinition.value = localizedFeatureDefinition
    featureLayers.value = localizedFeatureDefinition?.layers ?? []
    profile.value = loadedProfile
    mapState.value = state
    composition.value = state.getComposition()
    unsubscribeFromState = state.subscribe(() => {
      composition.value = state.getComposition()
    })
  } catch (error) {
    if (abortController.signal.aborted) return

    const profileError =
      error instanceof Error ? error : new ProfileConfigurationError(props.profileResource, '/', 'could not be loaded')
    errorMessage.value = profileError.message
    props.onFatal(profileError)
  }
})

onBeforeUnmount(() => {
  abortController.abort()
  unsubscribeFromState?.()
})
</script>

<template>
  <div
    class="map-runtime-root"
    :lang="localization.effectiveLocale"
    :aria-busy="!profile && !errorMessage"
  >
    <InteractiveMap
      v-if="profile && mapDefinition && mapState && composition && initialView"
      :initial-view="initialView"
      :home-view="profile.initialView"
      :allow-layer-reorder="profile.allowLayerReorder !== false"
      :sync-url="syncUrl"
      :keep-initial-view="keepInitialView"
      :linked-feature="linkedFeature"
      :interaction-mode="profile.interactionMode"
      :click-tolerance="profile.clickTolerance"
      :search="profile.widgets?.search"
      :measurement="profile.widgets?.measurement"
      :graticule="profile.widgets?.graticule"
      :linked-grid="linkedGrid"
      :swipe-choices="profile.widgets?.swipe?.selectableLayers"
      :compact-breakpoint="profile.compactBreakpoint"
      :desktop-layer-control="profile.desktopLayerControl"
      :projection-switcher="profile.projectionSwitcher"
      :layers="layers"
      :feature-layers="featureLayers"
      :composition="composition"
      :state-store="mapState"
      :editor="editor"
      :editing-requested="profile.editing?.enabled"
      :editing-error="editingError"
      :accessible-name="runtimeAccessibleName()"
      :on-ready="onReady"
      :on-fatal="onFatal"
    />
    <p v-else-if="errorMessage" class="map-runtime-message map-runtime-message--error" role="alert">
      {{ translate('map.configurationError') }} {{ errorMessage }}
    </p>
    <p v-else class="map-runtime-message" role="status">
      {{ translate('map.loadingConfiguration') }}
    </p>
  </div>
</template>
