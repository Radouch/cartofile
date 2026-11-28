import { supportsLayerOpacity } from '../types'
import { resolveLocalizedLayers, resolveLocalizedText } from '../localization/configuration'
import type {
  MapDefinitionV2,
  MapLayerV2,
  MapPresentationV2,
  PresentationProfileV2,
  ResolvedFeatureDefinitionV2,
  ResolvedFeatureLayerV2,
  ResolvedMapLayerV2,
  SwipeMapPresentationV2,
} from '../types'
import { ProfileConfigurationError } from './loadPresentationProfile'

export interface MapStateSnapshotV2 {
  readonly baseId: string
  readonly overlayIds: readonly string[]
  readonly overlayOrder: readonly string[]
  readonly overlayOpacityOverridesById: Readonly<Record<string, number>>
  readonly featureIds: readonly string[]
  readonly featureOrder: readonly string[]
}

export interface ResolvedMapPaneV2 {
  readonly label: string
  readonly base: ResolvedMapLayerV2
  readonly overlays: readonly ResolvedMapLayerV2[]
  readonly layers: readonly ResolvedMapLayerV2[]
  readonly features: readonly ResolvedFeatureLayerV2[]
  readonly effectiveOpacityByLayerId: Readonly<Record<string, number>>
}

export interface ResolvedMapCompositionV2 {
  readonly mapState: MapStateSnapshotV2
  readonly presentation: MapPresentationV2['type']
  readonly base: ResolvedMapLayerV2
  readonly overlays: readonly ResolvedMapLayerV2[]
  readonly layers: readonly ResolvedMapLayerV2[]
  readonly features: readonly ResolvedFeatureLayerV2[]
  readonly effectiveOpacityByLayerId: Readonly<Record<string, number>>
  readonly swipe?: {
    readonly left: ResolvedMapPaneV2
    readonly right: ResolvedMapPaneV2
  }
}

export interface MapStateStoreV2 {
  readonly state: MapStateSnapshotV2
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
  subscribe(listener: (state: MapStateSnapshotV2) => void): () => void
}

export function resolveMapState(
  definition: MapDefinitionV2,
  profile: PresentationProfileV2,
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
    if (profile.mapPresentation.type !== 'single') {
      throw new ProfileConfigurationError(profileResource, '/editing/enabled', 'editing requires a single map')
    }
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

  return {
    baseId: base.id,
    overlayIds: overlayOrder.filter((layerId) => visibleOverlayIds.has(layerId)),
    overlayOrder,
    overlayOpacityOverridesById: {},
    featureIds: featureOrder.filter((layerId) => visibleFeatureIds.has(layerId)),
    featureOrder,
  }
}

export function resolveMapComposition(
  definition: MapDefinitionV2,
  profile: PresentationProfileV2,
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
  profile: PresentationProfileV2,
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
  const presentation = profile.mapPresentation

  return {
    mapState: {
      ...mapState,
      baseId: base.id,
      overlayIds,
      overlayOrder,
      featureIds,
      featureOrder,
    },
    presentation: presentation.type,
    base,
    overlays,
    layers,
    features,
    effectiveOpacityByLayerId,
    ...(presentation.type === 'swipe'
      ? {
          swipe: resolveSwipePresentation(
            definition,
            presentation,
            base,
            overlays,
            resolvedLayersById,
            profileResource,
            mapState.overlayOpacityOverridesById,
            requestedLocale,
            featureOrder,
            features,
          ),
        }
      : {}),
  }
}

export function createMapState(
  definition: MapDefinitionV2,
  profile: PresentationProfileV2,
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
      currentState = { ...currentState, overlayIds, overlayOrder }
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
      currentState = { ...currentState, featureIds, featureOrder }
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

function resolveInitialBase(
  definition: MapDefinitionV2,
  layersById: ReadonlyMap<string, MapLayerV2>,
  profile: PresentationProfileV2,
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

function resolveSwipePresentation(
  definition: MapDefinitionV2,
  presentation: SwipeMapPresentationV2,
  base: ResolvedMapLayerV2,
  activeOverlays: readonly ResolvedMapLayerV2[],
  layersById: ReadonlyMap<string, ResolvedMapLayerV2>,
  profileResource: string,
  opacityOverridesById: Readonly<Record<string, number>>,
  requestedLocale: string,
  featureOrder: readonly string[],
  activeFeatures: readonly ResolvedFeatureLayerV2[],
): {
  readonly left: ResolvedMapPaneV2
  readonly right: ResolvedMapPaneV2
} {
  return {
    left: resolveSwipeSide(
      definition,
      'left',
      presentation.left,
      base,
      activeOverlays,
      layersById,
      profileResource,
      opacityOverridesById,
      requestedLocale,
      featureOrder,
      activeFeatures,
    ),
    right: resolveSwipeSide(
      definition,
      'right',
      presentation.right,
      base,
      activeOverlays,
      layersById,
      profileResource,
      opacityOverridesById,
      requestedLocale,
      featureOrder,
      activeFeatures,
    ),
  }
}

function resolveSwipeSide(
  definition: MapDefinitionV2,
  side: 'left' | 'right',
  configuredSide: SwipeMapPresentationV2['left'],
  base: ResolvedMapLayerV2,
  activeOverlays: readonly ResolvedMapLayerV2[],
  layersById: ReadonlyMap<string, ResolvedMapLayerV2>,
  profileResource: string,
  opacityOverridesById: Readonly<Record<string, number>>,
  requestedLocale: string,
  featureOrder: readonly string[],
  activeFeatures: readonly ResolvedFeatureLayerV2[],
): ResolvedMapPaneV2 {
  const membership = resolveOverlayIds(
    definition,
    layersById,
    configuredSide.overlays,
    `/mapPresentation/${side}/overlays`,
    profileResource,
  )
  const membershipIds = new Set(membership)
  const overlays = activeOverlays.filter((layer) => membershipIds.has(layer.id))
  const featureMembershipIds = resolveFeatureMembership(
    configuredSide.featureLayers ?? [],
    featureOrder,
    `/mapPresentation/${side}/featureLayers`,
    profileResource,
  )
  const features = featureOrder
    .filter((layerId) => featureMembershipIds.has(layerId))
    .map((layerId) => activeFeatures.find((layer) => layer.id === layerId))
    .filter((layer): layer is ResolvedFeatureLayerV2 => layer !== undefined)

  return {
    label: resolveLocalizedText(configuredSide.label, requestedLocale),
    base,
    overlays,
    layers: [base, ...overlays],
    features,
    effectiveOpacityByLayerId: getEffectiveOpacityByLayerId([base, ...overlays], opacityOverridesById),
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
  profile: PresentationProfileV2,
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
