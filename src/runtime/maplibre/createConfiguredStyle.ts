import type {
  SourceSpecification,
  StyleSpecification,
} from 'maplibre-gl'

import { supportsLayerOpacity } from '../types'
import type { MapLayerV2, MapProjection, ResolvedFeatureLayerV2 } from '../types'
import { createFeatureRenderPlan } from './featureStyle'
import { createGraticuleLayers, createGraticuleSource, GRATICULE_SOURCE_ID, type Graticule } from './graticule'
import {
  createPolarNoDataLayers,
  createPolarNoDataSource,
  POLAR_NO_DATA_SOURCE_ID,
} from './polarNoDataMask'

export interface RenderedLayerComposition {
  readonly layers: readonly MapLayerV2[]
  readonly features?: readonly ResolvedFeatureLayerV2[]
  readonly effectiveOpacityByLayerId?: Readonly<Record<string, number>>
}

export type RenderedComposition = readonly MapLayerV2[] | RenderedLayerComposition

export function normalizeRenderedComposition(
  composition: RenderedComposition,
): RenderedLayerComposition {
  if (!('layers' in composition)) return { layers: composition }
  return composition
}

export function getEffectiveLayerOpacity(
  composition: RenderedLayerComposition,
  layer: MapLayerV2,
): number | undefined {
  if (!supportsLayerOpacity(layer)) return undefined
  return composition.effectiveOpacityByLayerId?.[layer.id] ?? layer.rendering?.opacity ?? 1
}

export function createConfiguredStyle(
  configuredComposition: RenderedComposition,
  projection: MapProjection,
  /** Present when the reader can turn the grid on. The lines go under the features. */
  grid?: { readonly visible: boolean; readonly graticule?: Graticule },
): StyleSpecification {
  const composition = normalizeRenderedComposition(configuredComposition)
  const sources: Record<string, SourceSpecification> = {}
  const layers: StyleSpecification['layers'][number][] = []

  for (const configuredLayer of composition.layers) {
    const sourceId = configuredLayer.id
    const commonSource = {
      tiles: [...configuredLayer.tiles],
      attribution: configuredLayer.attribution,
      ...(configuredLayer.tileSize !== undefined ? { tileSize: configuredLayer.tileSize } : {}),
      ...(configuredLayer.minZoom !== undefined ? { minzoom: configuredLayer.minZoom } : {}),
      ...(configuredLayer.maxZoom !== undefined ? { maxzoom: configuredLayer.maxZoom } : {}),
      ...(configuredLayer.scheme !== undefined ? { scheme: configuredLayer.scheme } : {}),
      ...(configuredLayer.bounds
        ? { bounds: [...configuredLayer.bounds] as [number, number, number, number] }
        : {}),
    }
    const effectiveOpacity = getEffectiveLayerOpacity(composition, configuredLayer)

    if (configuredLayer.type === 'hillshade') {
      sources[sourceId] = {
        type: 'raster-dem',
        ...commonSource,
        encoding: configuredLayer.encoding,
      }
      layers.push({
        id: configuredLayer.id,
        type: 'hillshade',
        source: sourceId,
        paint: {
          ...(configuredLayer.rendering?.exaggeration !== undefined
            ? { 'hillshade-exaggeration': configuredLayer.rendering.exaggeration }
            : {}),
          ...(configuredLayer.rendering?.illuminationDirection !== undefined
            ? { 'hillshade-illumination-direction': configuredLayer.rendering.illuminationDirection }
            : {}),
          ...(configuredLayer.rendering?.shadowColor !== undefined
            ? { 'hillshade-shadow-color': configuredLayer.rendering.shadowColor }
            : {}),
          ...(configuredLayer.rendering?.highlightColor !== undefined
            ? { 'hillshade-highlight-color': configuredLayer.rendering.highlightColor }
            : {}),
          ...(configuredLayer.rendering?.accentColor !== undefined
            ? { 'hillshade-accent-color': configuredLayer.rendering.accentColor }
            : {}),
        },
      })
      continue
    }

    sources[sourceId] = { type: 'raster', ...commonSource }
    layers.push({
      id: configuredLayer.id,
      type: 'raster',
      source: sourceId,
      paint: {
        'raster-fade-duration': 0,
        ...(effectiveOpacity !== undefined ? { 'raster-opacity': effectiveOpacity } : {}),
        ...(configuredLayer.rendering?.saturation !== undefined
          ? { 'raster-saturation': configuredLayer.rendering.saturation }
          : {}),
        ...(configuredLayer.rendering?.contrast !== undefined
          ? { 'raster-contrast': configuredLayer.rendering.contrast }
          : {}),
      },
    })
  }

  const featurePlan = createFeatureRenderPlan(composition.features ?? [])
  sources[POLAR_NO_DATA_SOURCE_ID] = createPolarNoDataSource()
  layers.push(...createPolarNoDataLayers(projection))
  if (grid) {
    sources[GRATICULE_SOURCE_ID] = createGraticuleSource(grid.graticule)
    layers.push(...createGraticuleLayers(grid.visible))
  }
  Object.assign(sources, featurePlan.sources)
  layers.push(...featurePlan.layers)

  return {
    version: 8,
    projection: { type: projection },
    sources,
    layers,
  }
}

export function collectAttributions(
  compositions: readonly RenderedComposition[],
): readonly string[] {
  return [
    ...new Set(
      compositions.flatMap((composition) =>
        [
          ...renderedLayers(composition).map((layer) => layer.attribution),
          ...renderedFeatures(composition).map((layer) => layer.source.attribution),
        ],
      ),
    ),
  ]
}

function renderedLayers(composition: RenderedComposition): readonly MapLayerV2[] {
  return normalizeRenderedComposition(composition).layers
}

function renderedFeatures(composition: RenderedComposition): readonly ResolvedFeatureLayerV2[] {
  return normalizeRenderedComposition(composition).features ?? []
}
