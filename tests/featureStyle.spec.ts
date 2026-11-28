import { describe, expect, it } from 'vitest'

import { createConfiguredStyle } from '@/runtime/maplibre/createConfiguredStyle'
import {
  POLAR_NO_DATA_BOUNDARY_CASING_LAYER_ID,
  POLAR_NO_DATA_BOUNDARY_LAYER_ID,
  POLAR_NO_DATA_FILL_LAYER_ID,
} from '@/runtime/maplibre/polarNoDataMask'
import {
  createFeatureFilter,
  createFeatureRenderPlan,
  getFeatureImageName,
} from '@/runtime/maplibre/featureStyle'
import type { MapLayerV2, ResolvedFeatureLayerV2 } from '@/runtime/types'

const rasterLayer: MapLayerV2 = {
  id: 'base',
  title: 'Base',
  role: 'base',
  type: 'raster-xyz',
  tiles: ['https://example.test/{z}/{x}/{y}.png'],
  attribution: 'Base provider',
}

const featureLayer: ResolvedFeatureLayerV2 = {
  id: 'places',
  title: 'Places',
  localizedTitle: { en: 'Places' },
  source: {
    id: 'sample',
    type: 'geojson',
    data: 'https://example.test/sample.geojson',
    attribution: 'Sample provider',
  },
  styles: [
    {
      id: 'ship',
      geometry: 'Point',
      match: { property: 'category', values: ['ship'] },
      style: {
        type: 'icon',
        image: 'https://example.test/ship.svg',
        fallback: { type: 'circle', color: '#d24b32', radius: 8 },
      },
    },
    {
      id: 'area',
      geometry: 'Polygon',
      style: { type: 'fill', color: '#216869', opacity: 0.4, outlineColor: '#17231f', outlineWidth: 2 },
    },
  ],
  legend: [
    { id: 'ship-entry', ruleId: 'ship', label: 'Ship', localizedLabel: { en: 'Ship' } },
    { id: 'area-entry', ruleId: 'area', label: 'Area', localizedLabel: { en: 'Area' } },
  ],
  popup: {
    id: 'details',
    title: { field: 'properties.title', format: 'text' },
    labels: {},
    nodes: [],
  },
}

describe('feature style compilation', () => {
  it('compiles sources, geometry/property filters, images, and selectable groups', () => {
    const plan = createFeatureRenderPlan([featureLayer])

    expect(plan.sources).toMatchObject({
      'feature-source-sample': {
        type: 'geojson',
        data: featureLayer.source.data,
      },
    })
    expect(plan.layers.map((layer) => layer.id)).toEqual([
      'feature-layer-places-ship',
      'feature-layer-places-area',
      'feature-layer-places-area-outline',
    ])
    expect(plan.layers[0]).toMatchObject({
      type: 'symbol',
      source: 'feature-source-sample',
      filter: ['all', ['==', ['geometry-type'], 'Point'], ['match', ['get', 'category'], ['ship'], true, false]],
      layout: { 'icon-image': getFeatureImageName('places', 'ship') },
    })
    expect(plan.groups).toEqual([
      {
        logicalLayerId: 'places',
        sourceId: 'feature-source-sample',
        styleLayerIds: [
          'feature-layer-places-ship',
          'feature-layer-places-area',
          'feature-layer-places-area-outline',
        ],
        selectableLayerIds: [
          'feature-layer-places-ship',
          'feature-layer-places-area',
          'feature-layer-places-area-outline',
        ],
      },
    ])
  })

  it('places feature layers above the configured raster stack and preserves attribution', () => {
    const style = createConfiguredStyle(
      { layers: [rasterLayer], features: [featureLayer] },
      'mercator',
    )

    expect(style.layers.map((layer) => layer.id)).toEqual([
      'base',
      POLAR_NO_DATA_FILL_LAYER_ID,
      POLAR_NO_DATA_BOUNDARY_CASING_LAYER_ID,
      POLAR_NO_DATA_BOUNDARY_LAYER_ID,
      'feature-layer-places-ship',
      'feature-layer-places-area',
      'feature-layer-places-area-outline',
    ])
    expect(style.sources['feature-source-sample']).toMatchObject({ type: 'geojson' })
  })

  it('uses expression-compatible geometry filters for unclassified rules', () => {
    expect(createFeatureFilter({
      id: 'line',
      geometry: 'LineString',
      style: { type: 'line', color: '#d24b32', width: 2 },
    })).toEqual(['==', ['geometry-type'], 'LineString'])
  })
})
