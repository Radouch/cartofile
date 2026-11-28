import { describe, expect, it, vi } from 'vitest'
import type { FeatureCollection } from 'geojson'

import {
  createPolarNoDataLayers,
  createPolarNoDataSource,
  POLAR_NO_DATA_BOUNDARY_CASING_LAYER_ID,
  POLAR_NO_DATA_BOUNDARY_LAYER_ID,
  POLAR_NO_DATA_FILL_LAYER_ID,
  setPolarNoDataMaskVisibility,
} from '@/runtime/maplibre/polarNoDataMask'

describe('polar no-data mask', () => {
  it('contains two cap polygons and two explicit latitude boundaries', () => {
    const source = createPolarNoDataSource()
    const features = (source.data as FeatureCollection).features

    expect(features).toHaveLength(4)
    expect(features.filter((feature) => feature.geometry.type === 'Polygon')).toHaveLength(2)
    expect(features.filter((feature) => feature.geometry.type === 'LineString')).toHaveLength(2)

    const polygons = features.filter((feature) => feature.geometry.type === 'Polygon')
    expect(polygons.map((feature) => feature.properties?.pole)).toEqual(['north', 'south'])
    expect(polygons[0]?.geometry.type).toBe('Polygon')
    expect(polygons[1]?.geometry.type).toBe('Polygon')
    expect(source.buffer).toBe(0)
    expect(source.tolerance).toBe(0)
  })

  it('creates the mask above configured raster content only in the globe', () => {
    const mercatorLayers = createPolarNoDataLayers('mercator')
    const globeLayers = createPolarNoDataLayers('globe')

    expect(mercatorLayers.map((layer) => layer.id)).toEqual([
      POLAR_NO_DATA_FILL_LAYER_ID,
      POLAR_NO_DATA_BOUNDARY_CASING_LAYER_ID,
      POLAR_NO_DATA_BOUNDARY_LAYER_ID,
    ])
    expect(mercatorLayers.every((layer) => layer.layout?.visibility === 'none')).toBe(true)
    expect(globeLayers.every((layer) => layer.layout?.visibility === 'visible')).toBe(true)
    expect(globeLayers[0]?.paint).toMatchObject({ 'fill-opacity': 1 })
  })

  it('updates all internal layers together when the projection changes', () => {
    const map = { setLayoutProperty: vi.fn() }

    setPolarNoDataMaskVisibility(map, 'globe')
    setPolarNoDataMaskVisibility(map, 'mercator')

    expect(map.setLayoutProperty).toHaveBeenNthCalledWith(1, POLAR_NO_DATA_FILL_LAYER_ID, 'visibility', 'visible')
    expect(map.setLayoutProperty).toHaveBeenLastCalledWith(
      POLAR_NO_DATA_BOUNDARY_LAYER_ID,
      'visibility',
      'none',
    )
    expect(map.setLayoutProperty).toHaveBeenCalledTimes(6)
  })
})
