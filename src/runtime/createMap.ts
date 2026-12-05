import { getWorkerUrl, setWorkerUrl } from 'maplibre-gl'
import { createApp } from 'vue'

import bundledWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { createMapSurface } from './shadowStyles'

import ConfiguredMap from './components/ConfiguredMap.vue'
import type { EditingEvent, MapEditing } from './editing/types'
import type { CreateMapOptions, MapInstance } from './types'

export type {
  EditableCollection,
  EditingEvent,
  EditingFormBinding,
  EditingIntegration,
  EditRequest,
  EditResult,
  EditableGeometry,
  GeometryFeature,
  JsonObject,
  MapEditing,
} from './editing/types'

export type {
  CreateMapOptions,
  InitialView,
  LocaleTag,
  LocalizedTextV2,
  LocalizedTextValueV2,
  MapInstance,
  MapProjection,
  MapDefinitionV2,
  MapLayerV2,
  PresentationProfileV3,
  SwipeWidgetConfigV3,
  SwipeWidgetLeftV3,
  SwipeWidgetRightV3,
  WidgetsConfigV3,
  FeatureDefinitionV2,
  FeatureLayerV2,
  FeaturePopupLabelV2,
  FeaturePopupTemplateV2,
  FeaturePopupValueV2,
  FeatureScreenPositionV1,
  FeatureSelectionV1,
  FeatureStyleRuleV1,
  ResolvedFeatureDefinitionV2,
  ResolvedFeatureLayerV2,
} from './types'

export function createMap(container: HTMLElement, options: CreateMapOptions): MapInstance {
  if (!(container instanceof HTMLElement)) {
    throw new TypeError('createMap container must be an HTMLElement')
  }
  if (!options?.mapDefinition || String(options.mapDefinition).trim() === '') {
    throw new TypeError('createMap options.mapDefinition must identify a map definition')
  }
  if (!options?.profile || String(options.profile).trim() === '') {
    throw new TypeError('createMap options.profile must identify a presentation profile')
  }

  // Vite emits the worker separately from the bundle that contains MapLibre.
  if (!getWorkerUrl()) setWorkerUrl(bundledWorkerUrl)

  let resolveReady: () => void
  let rejectReady: (error: Error) => void
  let disposed = false
  let readySettled = false
  const editingListeners = new Set<(event: EditingEvent) => void>()
  let markChangesSaved = () => {}
  const editing: MapEditing | undefined = options.editingIntegration && {
    subscribe(listener) {
      if (!disposed) editingListeners.add(listener)
      return () => { editingListeners.delete(listener) }
    },
    markChangesSaved() {
      if (!disposed) markChangesSaved()
    },
  }

  const ready = new Promise<void>((resolve, reject) => {
    resolveReady = resolve
    rejectReady = reject
  })

  const { host, mount } = createMapSurface(container, options.stylesheet)
  const originalAccessibleName = container.getAttribute('aria-label')
  const accessibleName = originalAccessibleName?.trim() || undefined
  container.removeAttribute('aria-label')

  const app = createApp(ConfiguredMap, {
    mapDefinitionResource: String(options.mapDefinition),
    profileResource: String(options.profile),
    featureDefinitionResource:
      options.featureDefinition !== undefined ? String(options.featureDefinition) : undefined,
    accessibleName,
    editingIntegration: options.editingIntegration,
    syncUrl: options.syncUrl === true,
    onEditorReady: (editor: { markChangesSaved(): void }) => {
      markChangesSaved = editor.markChangesSaved
    },
    onEditingEvent: (event: EditingEvent) => {
      for (const listener of editingListeners) {
        try {
          listener(structuredClone(event))
        } catch (error) {
          console.error('Map editing listener failed.', error)
        }
      }
    },
    onReady: () => {
      readySettled = true
      resolveReady()
    },
    onFatal: (error: Error) => {
      readySettled = true
      rejectReady(error)
    },
  })

  app.mount(mount)

  return {
    ready,
    ...(editing ? { editing } : {}),
    dispose() {
      if (disposed) return
      disposed = true
      editingListeners.clear()
      if (!readySettled) {
        readySettled = true
        rejectReady(new Error('Map was disposed before it became ready'))
      }
      app.unmount()
      host.remove()
      if (originalAccessibleName !== null) {
        container.setAttribute('aria-label', originalAccessibleName)
      }
    },
  }
}
