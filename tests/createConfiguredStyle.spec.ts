import { describe, expect, it } from 'vitest'

import {
  collectAttributions,
  createConfiguredStyle,
} from '@/runtime/maplibre/createConfiguredStyle'
import {
  POLAR_NO_DATA_BOUNDARY_CASING_LAYER_ID,
  POLAR_NO_DATA_BOUNDARY_LAYER_ID,
  POLAR_NO_DATA_FILL_LAYER_ID,
  POLAR_NO_DATA_SOURCE_ID,
} from '@/runtime/maplibre/polarNoDataMask'
import type { MapLayerV2 } from '@/runtime/types'

const rasterLayer: MapLayerV2 = {
  id: 'raster-base',
  title: 'Raster base',
  role: 'base',
  type: 'raster-xyz',
  tiles: ['https://example.test/raster/{z}/{x}/{y}.png'],
  tileSize: 256,
  attribution: 'Raster provider',
  rendering: { saturation: -1, contrast: 0.35 },
}

const hillshadeLayer: MapLayerV2 = {
  id: 'terrain',
  title: 'Terrain',
  role: 'base',
  type: 'hillshade',
  tiles: ['https://example.test/dem/{z}/{x}/{y}.webp'],
  tileSize: 512,
  attribution: 'Terrain provider',
  encoding: 'terrarium',
  rendering: { exaggeration: 0.25, shadowColor: '#473b24' },
}

const wmsLayer: MapLayerV2 = {
  id: 'wms-overlay',
  title: 'WMS overlay',
  role: 'overlay',
  type: 'raster-wms',
  tiles: ['https://example.test/wms?bbox={bbox-epsg-3857}'],
  tileSize: 256,
  attribution: 'WMS provider',
  rendering: { opacity: 0.45 },
}

const wmtsLayer: MapLayerV2 = {
  id: 'wmts-base',
  title: 'WMTS base',
  role: 'base',
  type: 'raster-wmts',
  tiles: ['https://example.test/wmts/{z}/{y}/{x}.jpg'],
  tileSize: 256,
  attribution: 'WMTS provider',
}

describe('createConfiguredStyle', () => {
  it('creates raster and raster-dem sources in configured order', () => {
    const rasterStyle = createConfiguredStyle([rasterLayer], 'mercator')
    const hillshadeStyle = createConfiguredStyle([hillshadeLayer], 'mercator')

    expect(rasterStyle.sources).toMatchObject({
      'raster-base': {
        type: 'raster',
        tiles: rasterLayer.tiles,
        tileSize: 256,
      },
    })
    expect(hillshadeStyle.sources).toMatchObject({
      terrain: {
        type: 'raster-dem',
        tiles: hillshadeLayer.tiles,
        tileSize: 512,
        encoding: 'terrarium',
      },
    })
    expect(rasterStyle.layers.map((layer) => layer.id)).toEqual([
      'raster-base',
      POLAR_NO_DATA_FILL_LAYER_ID,
      POLAR_NO_DATA_BOUNDARY_CASING_LAYER_ID,
      POLAR_NO_DATA_BOUNDARY_LAYER_ID,
    ])
    expect(hillshadeStyle.layers.map((layer) => layer.id)).toEqual([
      'terrain',
      POLAR_NO_DATA_FILL_LAYER_ID,
      POLAR_NO_DATA_BOUNDARY_CASING_LAYER_ID,
      POLAR_NO_DATA_BOUNDARY_LAYER_ID,
    ])
  })

  it('creates WMS and WMTS sources as raster layers', () => {
    const style = createConfiguredStyle([wmsLayer, wmtsLayer], 'mercator')

    expect(style.sources).toMatchObject({
      'wms-overlay': {
        type: 'raster',
        tiles: wmsLayer.tiles,
        tileSize: 256,
      },
      'wmts-base': {
        type: 'raster',
        tiles: wmtsLayer.tiles,
        tileSize: 256,
      },
    })
    expect(style.layers.map((layer) => layer.id)).toEqual([
      'wms-overlay',
      'wmts-base',
      POLAR_NO_DATA_FILL_LAYER_ID,
      POLAR_NO_DATA_BOUNDARY_CASING_LAYER_ID,
      POLAR_NO_DATA_BOUNDARY_LAYER_ID,
    ])
    expect(style.layers.slice(0, 2).every((layer) => layer.type === 'raster')).toBe(true)
    expect(style.layers[0]?.paint).toMatchObject({ 'raster-opacity': 0.45 })
  })

  it('applies effective session opacity without changing source templates', () => {
    const style = createConfiguredStyle(
      {
        layers: [wmsLayer],
        effectiveOpacityByLayerId: { 'wms-overlay': 0.2 },
      },
      'mercator',
    )

    expect(style.sources['wms-overlay']).toMatchObject({ tiles: wmsLayer.tiles })
    expect(style.layers[0]?.paint).toMatchObject({ 'raster-opacity': 0.2 })
  })

  it('maps configured rendering without exposing arbitrary MapLibre paint', () => {
    const rasterStyle = createConfiguredStyle([rasterLayer], 'globe')
    const hillshadeStyle = createConfiguredStyle([hillshadeLayer], 'globe')

    expect(rasterStyle.projection).toEqual({ type: 'globe' })
    expect(rasterStyle.layers[0]?.paint).toMatchObject({
      'raster-saturation': -1,
      'raster-contrast': 0.35,
    })
    expect(hillshadeStyle.layers[0]?.paint).toMatchObject({
      'hillshade-exaggeration': 0.25,
      'hillshade-shadow-color': '#473b24',
    })
    expect(rasterStyle.layers.find((layer) => layer.id === POLAR_NO_DATA_FILL_LAYER_ID)).toMatchObject({
      type: 'fill',
      source: POLAR_NO_DATA_SOURCE_ID,
      layout: { visibility: 'visible' },
      paint: { 'fill-color': '#b8c2cc', 'fill-opacity': 1 },
    })
    expect(hillshadeStyle.layers.find((layer) => layer.id === POLAR_NO_DATA_FILL_LAYER_ID)).toMatchObject({
      layout: { visibility: 'visible' },
    })
    expect(rasterStyle.sources[POLAR_NO_DATA_SOURCE_ID]).toMatchObject({
      type: 'geojson',
      buffer: 0,
      tolerance: 0,
    })
    expect(hillshadeStyle.layers.some((layer) => layer.type === 'background')).toBe(false)
  })

  it('hides the polar mask layers in Mercator while retaining the inline source', () => {
    const style = createConfiguredStyle([rasterLayer], 'mercator')

    expect(style.sources[POLAR_NO_DATA_SOURCE_ID]).toBeDefined()
    expect(style.layers.filter((layer) => layer.id.startsWith('__emc-polar-no-data-'))).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: POLAR_NO_DATA_FILL_LAYER_ID,
          layout: expect.objectContaining({ visibility: 'none' }),
        }),
        expect.objectContaining({
          id: POLAR_NO_DATA_BOUNDARY_CASING_LAYER_ID,
          layout: expect.objectContaining({ visibility: 'none' }),
        }),
        expect.objectContaining({
          id: POLAR_NO_DATA_BOUNDARY_LAYER_ID,
          layout: expect.objectContaining({ visibility: 'none' }),
        }),
      ]),
    )
  })

  it('deduplicates attribution across supplied rendered layer stacks', () => {
    expect(collectAttributions([[rasterLayer], [rasterLayer, hillshadeLayer]])).toEqual([
      'Raster provider',
      'Terrain provider',
    ])
  })

  it('collects attribution only from supplied rendered compositions', () => {
    expect(
      collectAttributions([{ layers: [rasterLayer] }, { layers: [hillshadeLayer] }]),
    ).toEqual(['Raster provider', 'Terrain provider'])
  })
})
