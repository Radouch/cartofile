import type {
  CircleLayerSpecification,
  FillLayerSpecification,
  LineLayerSpecification,
  SourceSpecification,
  StyleSpecification,
  SymbolLayerSpecification,
} from 'maplibre-gl'

import type {
  FeatureCircleStyleV1,
  FeatureIconStyleV1,
  FeatureMatchV1,
  FeatureStyleRuleV1,
  FeatureStyleV1,
  ResolvedFeatureLayerV2,
} from '../types'

export interface FeatureImageAssetV1 {
  readonly name: string
  readonly url: string
  readonly fallback: FeatureCircleStyleV1
}

export interface RenderedFeatureGroupV1 {
  readonly logicalLayerId: string
  readonly sourceId: string
  readonly styleLayerIds: readonly string[]
  readonly selectableLayerIds: readonly string[]
}

export interface FeatureRenderPlanV1 {
  readonly sources: Readonly<Record<string, SourceSpecification>>
  readonly layers: readonly StyleSpecification['layers'][number][]
  readonly groups: readonly RenderedFeatureGroupV1[]
  readonly images: readonly FeatureImageAssetV1[]
}

export function createFeatureRenderPlan(
  featureLayers: readonly ResolvedFeatureLayerV2[],
): FeatureRenderPlanV1 {
  const sources: Record<string, SourceSpecification> = {}
  const layers: StyleSpecification['layers'][number][] = []
  const groups: RenderedFeatureGroupV1[] = []
  const images: FeatureImageAssetV1[] = []
  const imageNames = new Set<string>()

  for (const featureLayer of featureLayers) {
    const sourceId = getFeatureSourceId(featureLayer.source.id)
    sources[sourceId] = {
      type: 'geojson',
      data: featureLayer.source.data,
      attribution: featureLayer.source.attribution,
    }

    const styleLayerIds: string[] = []
    const selectableLayerIds: string[] = []
    for (const rule of featureLayer.styles) {
      const ruleLayerId = getFeatureStyleLayerId(featureLayer.id, rule.id)
      const filter = createFeatureFilter(rule)
      const styleLayers = createStyleLayers(ruleLayerId, sourceId, rule, filter)
      layers.push(...styleLayers)
      styleLayerIds.push(...styleLayers.map((layer) => layer.id))
      selectableLayerIds.push(...styleLayers.map((layer) => layer.id))

      if (rule.style.type === 'icon') {
        const imageName = getFeatureImageName(featureLayer.id, rule.id)
        if (!imageNames.has(imageName)) {
          imageNames.add(imageName)
          images.push({
            name: imageName,
            url: rule.style.image,
            fallback: rule.style.fallback,
          })
        }
      }
    }

    groups.push({
      logicalLayerId: featureLayer.id,
      sourceId,
      styleLayerIds,
      selectableLayerIds,
    })
  }

  return { sources, layers, groups, images }
}

export function getFeatureSourceId(sourceId: string): string {
  return `feature-source-${sourceId}`
}

export function getFeatureStyleLayerId(layerId: string, ruleId: string): string {
  return `feature-layer-${layerId}-${ruleId}`
}

export function getFeatureImageName(layerId: string, ruleId: string): string {
  return `feature-image-${layerId}-${ruleId}`
}

export function createFeatureFilter(rule: FeatureStyleRuleV1): unknown[] {
  const geometryFilter = ['==', ['geometry-type'], rule.geometry]
  if (!rule.match) return geometryFilter
  return ['all', geometryFilter, createMatchFilter(rule.match)]
}

function createMatchFilter(match: FeatureMatchV1): unknown[] {
  return ['match', ['get', match.property], [...match.values], true, false]
}

function createStyleLayers(
  ruleLayerId: string,
  sourceId: string,
  rule: FeatureStyleRuleV1,
  filter: unknown[],
): StyleSpecification['layers'][number][] {
  switch (rule.style.type) {
    case 'circle':
      return [createCircleLayer(ruleLayerId, sourceId, rule.style, filter)]
    case 'icon':
      return [createIconLayer(ruleLayerId, sourceId, rule.style, filter)]
    case 'line':
      return [createLineLayer(ruleLayerId, sourceId, rule.style, filter)]
    case 'fill':
      return createFillLayers(ruleLayerId, sourceId, rule.style, filter)
  }
}

function createCircleLayer(
  id: string,
  source: string,
  style: FeatureCircleStyleV1,
  filter: unknown[],
): CircleLayerSpecification {
  return {
    id,
    type: 'circle',
    source,
    filter: filter as CircleLayerSpecification['filter'],
    paint: {
      'circle-color': style.color,
      'circle-radius': style.radius,
      ...(style.strokeColor !== undefined ? { 'circle-stroke-color': style.strokeColor } : {}),
      ...(style.strokeWidth !== undefined ? { 'circle-stroke-width': style.strokeWidth } : {}),
    },
  }
}

function createIconLayer(
  id: string,
  source: string,
  style: FeatureIconStyleV1,
  filter: unknown[],
): SymbolLayerSpecification {
  return {
    id,
    type: 'symbol',
    source,
    filter: filter as SymbolLayerSpecification['filter'],
    layout: {
      'icon-image': getFeatureImageNameFromStyleLayerId(id),
      'icon-size': style.size ?? 1,
      'icon-anchor': style.anchor ?? 'center',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    },
  }
}

function getFeatureImageNameFromStyleLayerId(styleLayerId: string): string {
  return styleLayerId.replace('feature-layer-', 'feature-image-')
}

function createLineLayer(
  id: string,
  source: string,
  style: Extract<FeatureStyleV1, { type: 'line' }>,
  filter: unknown[],
): LineLayerSpecification {
  return {
    id,
    type: 'line',
    source,
    filter: filter as LineLayerSpecification['filter'],
    paint: {
      'line-color': style.color,
      'line-width': style.width,
      ...(style.dashArray !== undefined ? { 'line-dasharray': [...style.dashArray] } : {}),
    },
  }
}

function createFillLayers(
  id: string,
  source: string,
  style: Extract<FeatureStyleV1, { type: 'fill' }>,
  filter: unknown[],
): (FillLayerSpecification | LineLayerSpecification)[] {
  const fillLayer: FillLayerSpecification = {
    id,
    type: 'fill',
    source,
    filter: filter as FillLayerSpecification['filter'],
    paint: {
      'fill-color': style.color,
      'fill-opacity': style.opacity ?? 1,
      ...(style.outlineColor !== undefined ? { 'fill-outline-color': style.outlineColor } : {}),
    },
  }
  if (style.outlineColor === undefined || style.outlineWidth === undefined) return [fillLayer]

  return [
    fillLayer,
    {
      id: `${id}-outline`,
      type: 'line',
      source,
      filter: filter as LineLayerSpecification['filter'],
      paint: {
        'line-color': style.outlineColor,
        'line-width': style.outlineWidth,
      },
    },
  ]
}
