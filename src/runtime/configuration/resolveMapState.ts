import { supportsLayerOpacity } from '../types'
import { resolveLocalizedLayers, resolveLocalizedText } from '../localization/configuration'
import type {
  MapDefinitionV2,
  MapLayerV2,
  PresentationProfileV3,
  ResolvedFeatureDefinitionV2,
  ResolvedFeatureLayerV2,
  ResolvedMapLayerV2,
  SwipeWidgetConfigV3,
} from '../types'
import { ProfileConfigurationError } from './loadPresentationProfile'

export interface SwipeStateSnapshotV3 {
  readonly active: boolean
  readonly position: number
  readonly rightBaseId: string
  readonly rightOverlayIds: readonly string[]
  readonly rightFeatureIds: readonly string[]
}

export interface MapStateSnapshotV2 {
  readonly baseId: string
  readonly overlayIds: readonly string[]
  readonly overlayOrder: readonly string[]
  readonly overlayOpacityOverridesById: Readonly<Record<string, number>>
  readonly featureIds: readonly string[]
  readonly featureOrder: readonly string[]
  readonly swipe?: SwipeStateSnapshotV3
}

export interface ResolvedMapPaneV2 {
  readonly label?: string
  readonly base: ResolvedMapLayerV2
  readonly overlays: readonly ResolvedMapLayerV2[]
  readonly layers: readonly ResolvedMapLayerV2[]
  readonly features: readonly ResolvedFeatureLayerV2[]
  readonly effectiveOpacityByLayerId: Readonly<Record<string, number>>
}

export interface ResolvedSwipeCompositionV3 {
  readonly enabled: boolean
  readonly active: boolean
  readonly allowLayerSelection: boolean
  readonly position: number
  readonly left: ResolvedMapPaneV2
  readonly right: ResolvedMapPaneV2
}

export interface ResolvedMapCompositionV2 {
  readonly mapState: MapStateSnapshotV2
  readonly base: ResolvedMapLayerV2
  readonly overlays: readonly ResolvedMapLayerV2[]
  readonly layers: readonly ResolvedMapLayerV2[]
  readonly features: readonly ResolvedFeatureLayerV2[]
  readonly effectiveOpacityByLayerId: Readonly<Record<string, number>>
  readonly swipe?: ResolvedSwipeCompositionV3
}

export interface MapStateStoreV2 {
  readonly state: MapStateSnapshotV2
  reset(): void
  getState(): MapStateSnapshotV2
  getComposition(): ResolvedMapCompositionV2
  setBase(layerId: string): void
  setOverlayVisible(layerId: string, visible: boolean): void
  setVisibleOverlays(layerIds: readonly string[]): void
  moveOverlay(layerId: string, direction: 'up' | 'down'): void
  setOverlayOpacity(layerId: string, opacity: number): void
  resetOverlayOpacity(layerId: string): void
  setFeatureVisible(layerId: string, visible: boolean): void
  moveFeature(layerId: string, direction: 'up' | 'down'): void
  setSwipeActive(active: boolean): void
  setSwipePosition(position: number): void
  setSwipeRightBase(layerId: string): void
  setSwipeRightOverlayVisible(layerId: string, visible: boolean): void
  setSwipeRightFeatureVisible(layerId: string, visible: boolean): void
  subscribe(listener: (state: MapStateSnapshotV2) => void): () => void
}

export function resolveMapState(
  definition: MapDefinitionV2,
  profile: PresentationProfileV3,
  profileResource: string,
  featureDefinition?: ResolvedFeatureDefinitionV2,
): MapStateSnapshotV2 {
  const layersById = indexLayers(definition)
  const base = resolveInitialBase(definition, layersById, profile, profileResource)
  const overlayIds = resolveOverlayIds(
    definition,
    layersById,
    profile.initialMapState.overlays,
    '/initialMapState/overlays',
    profileResource,
  )
  const overlayOrder = getOverlayOrder(definition)
  const visibleOverlayIds = new Set(overlayIds)
  const featureOrder = getFeatureOrder(featureDefinition)
  if (profile.editing?.enabled) {
    profile.editing.featureLayers.forEach((id, index) => {
      if (!featureOrder.includes(id)) {
        throw new ProfileConfigurationError(profileResource, '/editing/featureLayers/' + index, 'unknown feature layer: ' + id)
      }
    })
  }
  const featureIds = resolveInitialFeatureIds(
    profile,
    featureDefinition,
    featureOrder,
    profileResource,
  )
  const visibleFeatureIds = new Set(featureIds)
  const swipe = resolveInitialSwipeState(
    definition,
    layersById,
    base,
    overlayOrder,
    featureDefinition,
    featureOrder,
    profile.widgets?.swipe,
    profileResource,
  )

  return {
    baseId: base.id,
    overlayIds: overlayOrder.filter((layerId) => visibleOverlayIds.has(layerId)),
    overlayOrder,
    overlayOpacityOverridesById: {},
    featureIds: featureOrder.filter((layerId) => visibleFeatureIds.has(layerId)),
    featureOrder,
    ...(swipe ? { swipe } : {}),
  }
}

export function resolveMapComposition(
  definition: MapDefinitionV2,
  profile: PresentationProfileV3,
  profileResource: string,
  requestedLocale = 'en',
  featureDefinition?: ResolvedFeatureDefinitionV2,
): ResolvedMapCompositionV2 {
  const mapState = resolveMapState(definition, profile, profileResource, featureDefinition)
  return composeMapLayers(
    definition,
    profile,
    mapState,
    profileResource,
    requestedLocale,
    featureDefinition,
  )
}

export function composeMapLayers(
  definition: MapDefinitionV2,
  profile: PresentationProfileV3,
  mapState: MapStateSnapshotV2,
  profileResource: string,
  requestedLocale = 'en',
  featureDefinition?: ResolvedFeatureDefinitionV2,
): ResolvedMapCompositionV2 {
  const resolvedLayers = resolveLocalizedLayers(definition.layers, requestedLocale)
  const resolvedLayersById = indexLayers({ layers: resolvedLayers })
  const base = resolveLayer(
    resolvedLayersById,
    mapState.baseId,
    '/base',
    'base',
    profileResource,
  )
  const overlayOrder = resolveOverlayOrder(
    definition,
    resolvedLayersById,
    mapState.overlayOrder,
    '/overlayOrder',
    profileResource,
  )
  const visibleOverlayIds = resolveOverlaySelection(
    resolvedLayersById,
    mapState.overlayIds,
    '/overlays',
    profileResource,
  )
  const overlayIds = overlayOrder.filter((layerId) => visibleOverlayIds.has(layerId))
  const overlays = overlayIds.map((layerId) => resolvedLayersById.get(layerId) as ResolvedMapLayerV2)
  const layers = [base, ...overlays]
  const resolvedFeatureLayers = resolveLocalizedFeatureLayers(featureDefinition, requestedLocale)
  const resolvedFeatureLayersById = new Map(resolvedFeatureLayers.map((layer) => [layer.id, layer]))
  const featureOrder = resolveFeatureOrder(
    resolvedFeatureLayers,
    mapState.featureOrder,
    '/featureOrder',
    profileResource,
  )
  const visibleFeatureIds = resolveFeatureSelection(
    resolvedFeatureLayersById,
    mapState.featureIds,
    '/features',
    profileResource,
  )
  const featureIds = featureOrder.filter((layerId) => visibleFeatureIds.has(layerId))
  const features = featureIds.map((layerId) => resolvedFeatureLayersById.get(layerId) as ResolvedFeatureLayerV2)
  const effectiveOpacityByLayerId = getEffectiveOpacityByLayerId(
    definition.layers,
    mapState.overlayOpacityOverridesById,
  )

  const swipeConfig = profile.widgets?.swipe
  const resolvedSwipe =
    swipeConfig?.enabled && mapState.swipe
      ? resolveSwipeComposition(
          swipeConfig,
          mapState.swipe,
          base,
          overlays,
          features,
          overlayOrder,
          featureOrder,
          resolvedLayersById,
          resolvedFeatureLayersById,
          mapState.overlayOpacityOverridesById,
          requestedLocale,
          profileResource,
        )
      : undefined

  return {
    mapState: {
      ...mapState,
      baseId: base.id,
      overlayIds,
      overlayOrder,
      featureIds,
      featureOrder,
      ...(resolvedSwipe
        ? {
            swipe: {
              active: resolvedSwipe.active,
              position: resolvedSwipe.position,
              rightBaseId: resolvedSwipe.right.base.id,
              rightOverlayIds: resolvedSwipe.right.overlays.map((layer) => layer.id),
              rightFeatureIds: resolvedSwipe.right.features.map((layer) => layer.id),
            },
          }
        : {}),
    },
    base,
    overlays,
    layers,
    features,
    effectiveOpacityByLayerId,
    ...(resolvedSwipe ? { swipe: resolvedSwipe } : {}),
  }
}

export function createMapState(
  definition: MapDefinitionV2,
  profile: PresentationProfileV3,
  profileResource: string,
  requestedLocale = 'en',
  featureDefinition?: ResolvedFeatureDefinitionV2,
): MapStateStoreV2 {
  let currentState = resolveMapState(definition, profile, profileResource, featureDefinition)
  composeMapLayers(
    definition,
    profile,
    currentState,
    profileResource,
    requestedLocale,
    featureDefinition,
  )
  const listeners = new Set<(state: MapStateSnapshotV2) => void>()

  const store: MapStateStoreV2 = {
    get state() {
      return currentState
    },
    reset() {
      currentState = resolveMapState(definition, profile, profileResource, featureDefinition)
      notify()
    },
    getState() {
      return currentState
    },
    getComposition() {
      return composeMapLayers(
        definition,
        profile,
        currentState,
        profileResource,
        requestedLocale,
        featureDefinition,
      )
    },
    setBase(layerId) {
      const layersById = indexLayers(definition)
      const base = resolveLayer(layersById, layerId, '/base', 'base', profileResource)
      if (base.id === currentState.baseId) return
      currentState = { ...currentState, baseId: base.id }
      notify()
    },
    setOverlayVisible(layerId, visible) {
      const layersById = indexLayers(definition)
      resolveLayer(layersById, layerId, '/overlays', 'overlay', profileResource)

      const visibleIds = new Set(currentState.overlayIds)
      if (visible) visibleIds.add(layerId)
      else visibleIds.delete(layerId)

      const overlayIds = currentState.overlayOrder.filter((id) => visibleIds.has(id))
      if (sameIds(overlayIds, currentState.overlayIds)) return
      currentState = { ...currentState, overlayIds }
      notify()
    },
    setVisibleOverlays(layerIds) {
      const layersById = indexLayers(definition)
      const requestedOverlayIds = resolveOverlaySelection(
        layersById,
        layerIds,
        '/overlays',
        profileResource,
      )
      const overlayIds = currentState.overlayOrder.filter((id) => requestedOverlayIds.has(id))
      if (sameIds(overlayIds, currentState.overlayIds)) return
      currentState = { ...currentState, overlayIds }
      notify()
    },
    moveOverlay(layerId, direction) {
      const layersById = indexLayers(definition)
      resolveLayer(layersById, layerId, '/overlayOrder', 'overlay', profileResource)

      const currentIndex = currentState.overlayOrder.indexOf(layerId)
      const targetIndex = direction === 'up' ? currentIndex + 1 : currentIndex - 1
      if (currentIndex < 0 || targetIndex < 0 || targetIndex >= currentState.overlayOrder.length) return

      const overlayOrder = [...currentState.overlayOrder]
      const [movedLayerId] = overlayOrder.splice(currentIndex, 1)
      if (movedLayerId === undefined) return
      overlayOrder.splice(targetIndex, 0, movedLayerId)

      const visibleIds = new Set(currentState.overlayIds)
      const overlayIds = overlayOrder.filter((id) => visibleIds.has(id))
      const swipe = currentState.swipe
        ? {
            ...currentState.swipe,
            rightOverlayIds: overlayOrder.filter((id) => currentState.swipe!.rightOverlayIds.includes(id)),
          }
        : undefined
      currentState = {
        ...currentState,
        overlayIds,
        overlayOrder,
        ...(swipe ? { swipe } : {}),
      }
      notify()
    },
    setOverlayOpacity(layerId, opacity) {
      const layersById = indexLayers(definition)
      const layer = resolveLayer(layersById, layerId, '/overlays', 'overlay', profileResource)
      if (!supportsLayerOpacity(layer)) {
        throw new TypeError(`Map layer "${layerId}" does not support opacity`)
      }
      if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) {
        throw new RangeError('Overlay opacity must be between 0 and 1')
      }

      const configuredOpacity = layer.rendering?.opacity ?? 1
      const currentOverride = currentState.overlayOpacityOverridesById[layerId]
      if (
        (opacity === configuredOpacity && currentOverride === undefined) ||
        currentOverride === opacity
      ) {
        return
      }

      const overlayOpacityOverridesById = { ...currentState.overlayOpacityOverridesById }
      if (opacity === configuredOpacity) delete overlayOpacityOverridesById[layerId]
      else overlayOpacityOverridesById[layerId] = opacity
      currentState = { ...currentState, overlayOpacityOverridesById }
      notify()
    },
    resetOverlayOpacity(layerId) {
      const layersById = indexLayers(definition)
      resolveLayer(layersById, layerId, '/overlays', 'overlay', profileResource)
      if (currentState.overlayOpacityOverridesById[layerId] === undefined) return

      const overlayOpacityOverridesById = { ...currentState.overlayOpacityOverridesById }
      delete overlayOpacityOverridesById[layerId]
      currentState = { ...currentState, overlayOpacityOverridesById }
      notify()
    },
    setFeatureVisible(layerId, visible) {
      const featureLayersById = indexFeatureLayers(featureDefinition)
      resolveFeatureLayer(featureLayersById, layerId, '/features', profileResource)

      const visibleIds = new Set(currentState.featureIds)
      if (visible) visibleIds.add(layerId)
      else visibleIds.delete(layerId)

      const featureIds = currentState.featureOrder.filter((id) => visibleIds.has(id))
      if (sameIds(featureIds, currentState.featureIds)) return
      currentState = { ...currentState, featureIds }
      notify()
    },
    moveFeature(layerId, direction) {
      const featureLayersById = indexFeatureLayers(featureDefinition)
      resolveFeatureLayer(featureLayersById, layerId, '/featureOrder', profileResource)

      const currentIndex = currentState.featureOrder.indexOf(layerId)
      const targetIndex = direction === 'up' ? currentIndex + 1 : currentIndex - 1
      if (currentIndex < 0 || targetIndex < 0 || targetIndex >= currentState.featureOrder.length) return

      const featureOrder = [...currentState.featureOrder]
      const [movedLayerId] = featureOrder.splice(currentIndex, 1)
      if (movedLayerId === undefined) return
      featureOrder.splice(targetIndex, 0, movedLayerId)

      const visibleIds = new Set(currentState.featureIds)
      const featureIds = featureOrder.filter((id) => visibleIds.has(id))
      const swipe = currentState.swipe
        ? {
            ...currentState.swipe,
            rightFeatureIds: featureOrder.filter((id) => currentState.swipe!.rightFeatureIds.includes(id)),
          }
        : undefined
      currentState = {
        ...currentState,
        featureIds,
        featureOrder,
        ...(swipe ? { swipe } : {}),
      }
      notify()
    },
    setSwipeActive(active) {
      const swipe = requireSwipeState(currentState.swipe)
      if (swipe.active === active) return
      currentState = { ...currentState, swipe: { ...swipe, active } }
      notify()
    },
    setSwipePosition(position) {
      const swipe = requireSwipeState(currentState.swipe)
      if (!Number.isFinite(position) || position < 0 || position > 100) {
        throw new RangeError('Swipe position must be between 0 and 100')
      }
      if (swipe.position === position) return
      currentState = { ...currentState, swipe: { ...swipe, position } }
      notify()
    },
    setSwipeRightBase(layerId) {
      const swipe = requireSwipeState(currentState.swipe)
      const layersById = indexLayers(definition)
      const base = resolveLayer(layersById, layerId, '/widgets/swipe/right/base', 'base', profileResource)
      if (base.id === swipe.rightBaseId) return
      currentState = { ...currentState, swipe: { ...swipe, rightBaseId: base.id } }
      notify()
    },
    setSwipeRightOverlayVisible(layerId, visible) {
      const swipe = requireSwipeState(currentState.swipe)
      const layersById = indexLayers(definition)
      resolveLayer(layersById, layerId, '/widgets/swipe/right/overlays', 'overlay', profileResource)

      const visibleIds = new Set(swipe.rightOverlayIds)
      if (visible) visibleIds.add(layerId)
      else visibleIds.delete(layerId)

      const rightOverlayIds = currentState.overlayOrder.filter((id) => visibleIds.has(id))
      if (sameIds(rightOverlayIds, swipe.rightOverlayIds)) return
      currentState = { ...currentState, swipe: { ...swipe, rightOverlayIds } }
      notify()
    },
    setSwipeRightFeatureVisible(layerId, visible) {
      const swipe = requireSwipeState(currentState.swipe)
      const featureLayersById = indexFeatureLayers(featureDefinition)
      resolveFeatureLayer(featureLayersById, layerId, '/widgets/swipe/right/featureLayers', profileResource)

      const visibleIds = new Set(swipe.rightFeatureIds)
      if (visible) visibleIds.add(layerId)
      else visibleIds.delete(layerId)

      const rightFeatureIds = currentState.featureOrder.filter((id) => visibleIds.has(id))
      if (sameIds(rightFeatureIds, swipe.rightFeatureIds)) return
      currentState = { ...currentState, swipe: { ...swipe, rightFeatureIds } }
      notify()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }

  return store

  function notify(): void {
    for (const listener of listeners) listener(currentState)
  }
}

function requireSwipeState(swipe: SwipeStateSnapshotV3 | undefined): SwipeStateSnapshotV3 {
  if (!swipe) {
    throw new Error('Swipe widget is not enabled')
  }
  return swipe
}

function resolveInitialBase(
  definition: MapDefinitionV2,
  layersById: ReadonlyMap<string, MapLayerV2>,
  profile: PresentationProfileV3,
  profileResource: string,
): MapLayerV2 {
  if (profile.initialMapState.base !== undefined) {
    return resolveLayer(
      layersById,
      profile.initialMapState.base,
      '/initialMapState/base',
      'base',
      profileResource,
    )
  }

  if (definition.defaultBase !== undefined) {
    return resolveLayer(layersById, definition.defaultBase, '/defaultBase', 'base', profileResource)
  }

  throw new ProfileConfigurationError(
    profileResource,
    '/initialMapState/base',
    'must identify a base layer when the map definition has no defaultBase',
  )
}

function resolveInitialSwipeState(
  definition: MapDefinitionV2,
  layersById: ReadonlyMap<string, MapLayerV2>,
  initialBase: MapLayerV2,
  overlayOrder: readonly string[],
  featureDefinition: ResolvedFeatureDefinitionV2 | undefined,
  featureOrder: readonly string[],
  swipeConfig: SwipeWidgetConfigV3 | undefined,
  profileResource: string,
): SwipeStateSnapshotV3 | undefined {
  if (!swipeConfig) return undefined

  const choices = swipeConfig.selectableLayers
  for (const [index, id] of (choices?.basemaps ?? []).entries()) {
    resolveLayer(layersById, id, `/widgets/swipe/selectableLayers/basemaps/${index}`, 'base', profileResource)
  }
  for (const [index, id] of (choices?.overlays ?? []).entries()) {
    resolveLayer(layersById, id, `/widgets/swipe/selectableLayers/overlays/${index}`, 'overlay', profileResource)
  }
  resolveFeatureMembership(choices?.featureLayers ?? [], featureOrder, '/widgets/swipe/selectableLayers/featureLayers', profileResource)

  if (!swipeConfig.enabled && swipeConfig.initiallyActive) {
    throw new ProfileConfigurationError(
      profileResource,
      '/widgets/swipe/initiallyActive',
      'cannot be true when the swipe widget is disabled',
    )
  }

  const rightBase =
    swipeConfig.right?.base !== undefined
      ? resolveLayer(layersById, swipeConfig.right.base, '/widgets/swipe/right/base', 'base', profileResource)
      : initialBase

  const rightOverlayIds =
    swipeConfig.right?.overlays !== undefined
      ? resolveOverlayIds(
          definition,
          layersById,
          swipeConfig.right.overlays,
          '/widgets/swipe/right/overlays',
          profileResource,
        )
      : []

  const requestedRightFeatureIds = swipeConfig.right?.featureLayers ?? []
  if (requestedRightFeatureIds.length > 0 && !featureDefinition) {
    throw new ProfileConfigurationError(
      profileResource,
      '/widgets/swipe/right/featureLayers',
      'requires a feature definition resource',
    )
  }
  const rightFeatureMembership = resolveFeatureMembership(
    requestedRightFeatureIds,
    featureOrder,
    '/widgets/swipe/right/featureLayers',
    profileResource,
  )
  const rightFeatureIds = featureOrder.filter((layerId) => rightFeatureMembership.has(layerId))

  if (!swipeConfig.enabled) return undefined

  const visibleRightOverlayIds = new Set(rightOverlayIds)

  return {
    active: swipeConfig.initiallyActive ?? false,
    position: swipeConfig.initialPosition ?? 50,
    rightBaseId: rightBase.id,
    rightOverlayIds: overlayOrder.filter((layerId) => visibleRightOverlayIds.has(layerId)),
    rightFeatureIds,
  }
}

function resolveSwipeComposition(
  swipeConfig: SwipeWidgetConfigV3,
  swipeState: SwipeStateSnapshotV3,
  leftBase: ResolvedMapLayerV2,
  leftOverlays: readonly ResolvedMapLayerV2[],
  leftFeatures: readonly ResolvedFeatureLayerV2[],
  overlayOrder: readonly string[],
  featureOrder: readonly string[],
  resolvedLayersById: ReadonlyMap<string, ResolvedMapLayerV2>,
  resolvedFeatureLayersById: ReadonlyMap<string, ResolvedFeatureLayerV2>,
  opacityOverridesById: Readonly<Record<string, number>>,
  requestedLocale: string,
  profileResource: string,
): ResolvedSwipeCompositionV3 {
  const rightBase = resolveLayer(
    resolvedLayersById,
    swipeState.rightBaseId,
    '/widgets/swipe/right/base',
    'base',
    profileResource,
  )
  const visibleRightOverlayIds = resolveOverlaySelection(
    resolvedLayersById,
    swipeState.rightOverlayIds,
    '/widgets/swipe/right/overlays',
    profileResource,
  )
  const rightOverlayIds = overlayOrder.filter((layerId) => visibleRightOverlayIds.has(layerId))
  const rightOverlays = rightOverlayIds.map(
    (layerId) => resolvedLayersById.get(layerId) as ResolvedMapLayerV2,
  )
  const visibleRightFeatureIds = resolveFeatureSelection(
    resolvedFeatureLayersById,
    swipeState.rightFeatureIds,
    '/widgets/swipe/right/featureLayers',
    profileResource,
  )
  const rightFeatureIds = featureOrder.filter((layerId) => visibleRightFeatureIds.has(layerId))
  const rightFeatures = rightFeatureIds.map(
    (layerId) => resolvedFeatureLayersById.get(layerId) as ResolvedFeatureLayerV2,
  )

  const leftLayers = [leftBase, ...leftOverlays]
  const rightLayers = [rightBase, ...rightOverlays]

  const leftLabel =
    swipeConfig.left?.label !== undefined
      ? resolveLocalizedText(swipeConfig.left.label, requestedLocale)
      : undefined
  const rightLabel =
    swipeConfig.right?.label !== undefined
      ? resolveLocalizedText(swipeConfig.right.label, requestedLocale)
      : undefined

  return {
    enabled: swipeConfig.enabled,
    active: swipeState.active,
    allowLayerSelection: swipeConfig.allowLayerSelection ?? true,
    position: swipeState.position,
    left: {
      ...(leftLabel !== undefined ? { label: leftLabel } : {}),
      base: leftBase,
      overlays: leftOverlays,
      layers: leftLayers,
      features: leftFeatures,
      effectiveOpacityByLayerId: getEffectiveOpacityByLayerId(leftLayers, opacityOverridesById),
    },
    right: {
      ...(rightLabel !== undefined ? { label: rightLabel } : {}),
      base: rightBase,
      overlays: rightOverlays,
      layers: rightLayers,
      features: rightFeatures,
      effectiveOpacityByLayerId: getEffectiveOpacityByLayerId(rightLayers, opacityOverridesById),
    },
  }
}

function resolveFeatureMembership(
  layerIds: readonly string[],
  featureOrder: readonly string[],
  configurationPath: string,
  profileResource: string,
): ReadonlySet<string> {
  const availableIds = new Set(featureOrder)
  const membership = new Set<string>()
  layerIds.forEach((layerId, index) => {
    if (membership.has(layerId)) {
      throw new ProfileConfigurationError(
        profileResource,
        `${configurationPath}/${index}`,
        `must not contain duplicate feature layer ID "${layerId}"`,
      )
    }
    if (!availableIds.has(layerId)) {
      throw new ProfileConfigurationError(
        profileResource,
        `${configurationPath}/${index}`,
        `references unknown feature layer "${layerId}"`,
      )
    }
    membership.add(layerId)
  })
  return membership
}

function resolveOverlayIds<T extends MapLayerV2>(
  definition: MapDefinitionV2,
  layersById: ReadonlyMap<string, T>,
  layerIds: readonly string[],
  configurationPath: string,
  profileResource: string,
): readonly string[] {
  const requestedIds = resolveOverlaySelection(layersById, layerIds, configurationPath, profileResource)
  return orderOverlayIds(definition, requestedIds)
}

function resolveOverlaySelection<T extends MapLayerV2>(
  layersById: ReadonlyMap<string, T>,
  layerIds: readonly string[],
  configurationPath: string,
  profileResource: string,
): ReadonlySet<string> {
  const requestedIds = new Set<string>()
  layerIds.forEach((layerId, index) => {
    if (requestedIds.has(layerId)) {
      throw new ProfileConfigurationError(
        profileResource,
        `${configurationPath}/${index}`,
        `must not contain duplicate overlay ID "${layerId}"`,
      )
    }
    requestedIds.add(layerId)
    resolveLayer(layersById, layerId, `${configurationPath}/${index}`, 'overlay', profileResource)
  })

  return requestedIds
}

function resolveOverlayOrder<T extends MapLayerV2>(
  definition: MapDefinitionV2,
  layersById: ReadonlyMap<string, T>,
  layerIds: readonly string[],
  configurationPath: string,
  profileResource: string,
): readonly string[] {
  const expectedLayerIds = getOverlayOrder(definition)
  if (layerIds.length !== expectedLayerIds.length) {
    throw new ProfileConfigurationError(
      profileResource,
      configurationPath,
      'must contain every overlay layer exactly once',
    )
  }

  const requestedIds = resolveOverlaySelection(
    layersById,
    layerIds,
    configurationPath,
    profileResource,
  )
  if (requestedIds.size !== expectedLayerIds.length) {
    throw new ProfileConfigurationError(
      profileResource,
      configurationPath,
      'must contain every overlay layer exactly once',
    )
  }

  return [...layerIds]
}

function resolveLayer<T extends MapLayerV2>(
  layersById: ReadonlyMap<string, T>,
  layerId: string,
  configurationPath: string,
  expectedRole: 'base' | 'overlay',
  profileResource: string,
): T {
  const layer = layersById.get(layerId)
  if (!layer) {
    throw new ProfileConfigurationError(
      profileResource,
      configurationPath,
      `references unknown map layer "${layerId}"`,
    )
  }
  if (layer.role !== expectedRole) {
    throw new ProfileConfigurationError(
      profileResource,
      configurationPath,
      `must reference ${expectedRole === 'overlay' ? 'an' : 'a'} ${expectedRole} layer`,
    )
  }
  return layer
}

function indexLayers<T extends MapLayerV2>(definition: { layers: readonly T[] }): ReadonlyMap<string, T> {
  return new Map(definition.layers.map((layer) => [layer.id, layer]))
}

function indexFeatureLayers(
  definition: ResolvedFeatureDefinitionV2 | undefined,
): ReadonlyMap<string, ResolvedFeatureLayerV2> {
  return new Map((definition?.layers ?? []).map((layer) => [layer.id, layer]))
}

function getFeatureOrder(definition: ResolvedFeatureDefinitionV2 | undefined): readonly string[] {
  return definition?.layers.map((layer) => layer.id) ?? []
}

function resolveInitialFeatureIds(
  profile: PresentationProfileV3,
  definition: ResolvedFeatureDefinitionV2 | undefined,
  featureOrder: readonly string[],
  profileResource: string,
): readonly string[] {
  const requestedIds = profile.initialFeatureState?.visible ?? []
  if (requestedIds.length === 0) return []
  if (!definition) {
    throw new ProfileConfigurationError(
      profileResource,
      '/initialFeatureState/visible',
      'requires a feature definition resource',
    )
  }
  const availableIds = new Set(featureOrder)
  requestedIds.forEach((layerId, index) => {
    if (!availableIds.has(layerId)) {
      throw new ProfileConfigurationError(
        profileResource,
        `/initialFeatureState/visible/${index}`,
        `references unknown feature layer "${layerId}"`,
      )
    }
  })
  return requestedIds
}

function resolveLocalizedFeatureLayers(
  definition: ResolvedFeatureDefinitionV2 | undefined,
  requestedLocale: string,
): readonly ResolvedFeatureLayerV2[] {
  return (definition?.layers ?? []).map((layer) => ({
    ...layer,
    title: resolveLocalizedText(layer.localizedTitle, requestedLocale),
    legend: layer.legend.map((entry) => ({
      ...entry,
      label: resolveLocalizedText(entry.localizedLabel, requestedLocale),
      ...(entry.localizedDescription
        ? { description: resolveLocalizedText(entry.localizedDescription, requestedLocale) }
        : {}),
    })),
  }))
}

function resolveFeatureLayer(
  layersById: ReadonlyMap<string, ResolvedFeatureLayerV2>,
  layerId: string,
  configurationPath: string,
  profileResource: string,
): ResolvedFeatureLayerV2 {
  const layer = layersById.get(layerId)
  if (!layer) {
    throw new ProfileConfigurationError(
      profileResource,
      configurationPath,
      `references unknown feature layer "${layerId}"`,
    )
  }
  return layer
}

function resolveFeatureSelection(
  layersById: ReadonlyMap<string, ResolvedFeatureLayerV2>,
  layerIds: readonly string[],
  configurationPath: string,
  profileResource: string,
): ReadonlySet<string> {
  const requestedIds = new Set<string>()
  layerIds.forEach((layerId, index) => {
    if (requestedIds.has(layerId)) {
      throw new ProfileConfigurationError(
        profileResource,
        `${configurationPath}/${index}`,
        `must not contain duplicate feature layer ID "${layerId}"`,
      )
    }
    requestedIds.add(layerId)
    resolveFeatureLayer(layersById, layerId, `${configurationPath}/${index}`, profileResource)
  })
  return requestedIds
}

function resolveFeatureOrder(
  layers: readonly ResolvedFeatureLayerV2[],
  layerIds: readonly string[],
  configurationPath: string,
  profileResource: string,
): readonly string[] {
  const expectedIds = layers.map((layer) => layer.id)
  if (layerIds.length !== expectedIds.length) {
    throw new ProfileConfigurationError(
      profileResource,
      configurationPath,
      'must contain every feature layer exactly once',
    )
  }
  const requestedIds = resolveFeatureSelection(
    new Map(layers.map((layer) => [layer.id, layer])),
    layerIds,
    configurationPath,
    profileResource,
  )
  if (requestedIds.size !== expectedIds.length) {
    throw new ProfileConfigurationError(
      profileResource,
      configurationPath,
      'must contain every feature layer exactly once',
    )
  }
  return [...layerIds]
}

function orderOverlayIds(
  definition: MapDefinitionV2,
  selectedIds: ReadonlySet<string>,
): readonly string[] {
  return definition.layers
    .filter((layer) => layer.role === 'overlay' && selectedIds.has(layer.id))
    .map((layer) => layer.id)
}

function getOverlayOrder(definition: MapDefinitionV2): readonly string[] {
  return definition.layers.filter((layer) => layer.role === 'overlay').map((layer) => layer.id)
}

function getEffectiveOpacityByLayerId(
  layers: readonly MapLayerV2[],
  opacityOverridesById: Readonly<Record<string, number>>,
): Readonly<Record<string, number>> {
  const effectiveOpacityByLayerId: Record<string, number> = {}
  for (const layer of layers) {
    if (!supportsLayerOpacity(layer)) continue
    effectiveOpacityByLayerId[layer.id] =
      opacityOverridesById[layer.id] ?? layer.rendering?.opacity ?? 1
  }
  return effectiveOpacityByLayerId
}

function sameIds(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((layerId, index) => layerId === right[index])
}
