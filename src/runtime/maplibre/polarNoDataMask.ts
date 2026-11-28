import type {
  FillLayerSpecification,
  GeoJSONSourceSpecification,
  LineLayerSpecification,
  Map,
} from 'maplibre-gl'
import type { Feature, LineString, Polygon } from 'geojson'

import type { MapProjection } from '../types'

export const POLAR_NO_DATA_SOURCE_ID = '__emc-polar-no-data-source'
export const POLAR_NO_DATA_FILL_LAYER_ID = '__emc-polar-no-data-fill'
export const POLAR_NO_DATA_BOUNDARY_CASING_LAYER_ID = '__emc-polar-no-data-boundary-casing'
export const POLAR_NO_DATA_BOUNDARY_LAYER_ID = '__emc-polar-no-data-boundary'

const POLAR_NO_DATA_INNER_LATITUDE = 85.049
const POLAR_NO_DATA_LONGITUDE_STEP = 5
const POLAR_NO_DATA_FILL_COLOR = '#b8c2cc'
const POLAR_NO_DATA_BOUNDARY_CASING_COLOR = '#f6f8fa'
const POLAR_NO_DATA_BOUNDARY_COLOR = '#344451'

type PolarCoordinate = [longitude: number, latitude: number]

export function createPolarNoDataSource(): GeoJSONSourceSpecification {
  return {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: [
        createPolarCapFeature('north'),
        createPolarCapFeature('south'),
        createPolarBoundaryFeature('north'),
        createPolarBoundaryFeature('south'),
      ],
    },
    buffer: 0,
    tolerance: 0,
  }
}

export function createPolarNoDataLayers(
  projection: MapProjection,
): readonly [FillLayerSpecification, LineLayerSpecification, LineLayerSpecification] {
  const visibility = projection === 'globe' ? 'visible' : 'none'
  const lineFilter = ['==', ['geometry-type'], 'LineString'] as LineLayerSpecification['filter']

  return [
    {
      id: POLAR_NO_DATA_FILL_LAYER_ID,
      type: 'fill',
      source: POLAR_NO_DATA_SOURCE_ID,
      filter: ['==', ['geometry-type'], 'Polygon'] as FillLayerSpecification['filter'],
      layout: { visibility },
      paint: {
        'fill-color': POLAR_NO_DATA_FILL_COLOR,
        'fill-opacity': 1,
      },
    },
    {
      id: POLAR_NO_DATA_BOUNDARY_CASING_LAYER_ID,
      type: 'line',
      source: POLAR_NO_DATA_SOURCE_ID,
      filter: lineFilter,
      layout: { visibility, 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': POLAR_NO_DATA_BOUNDARY_CASING_COLOR,
        'line-width': 4,
      },
    },
    {
      id: POLAR_NO_DATA_BOUNDARY_LAYER_ID,
      type: 'line',
      source: POLAR_NO_DATA_SOURCE_ID,
      filter: lineFilter,
      layout: { visibility, 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': POLAR_NO_DATA_BOUNDARY_COLOR,
        'line-width': 2,
      },
    },
  ]
}

export function setPolarNoDataMaskVisibility(
  map: Pick<Map, 'setLayoutProperty'>,
  projection: MapProjection,
): void {
  const visibility = projection === 'globe' ? 'visible' : 'none'
  map.setLayoutProperty(POLAR_NO_DATA_FILL_LAYER_ID, 'visibility', visibility)
  map.setLayoutProperty(POLAR_NO_DATA_BOUNDARY_CASING_LAYER_ID, 'visibility', visibility)
  map.setLayoutProperty(POLAR_NO_DATA_BOUNDARY_LAYER_ID, 'visibility', visibility)
}

function createPolarCapFeature(
  pole: 'north' | 'south',
): Feature<Polygon> {
  const poleLatitude = pole === 'north' ? 90 : -90
  const ring: PolarCoordinate[] = []

  for (let longitude = -180; longitude <= 180; longitude += POLAR_NO_DATA_LONGITUDE_STEP) {
    ring.push([longitude, POLAR_NO_DATA_INNER_LATITUDE * (pole === 'north' ? 1 : -1)])
  }

  ring.push([180, poleLatitude], [-180, poleLatitude], [-180, ring[0]![1]])

  return {
    type: 'Feature',
    properties: { pole },
    geometry: {
      type: 'Polygon',
      coordinates: [ring],
    },
  }
}

function createPolarBoundaryFeature(
  pole: 'north' | 'south',
): Feature<LineString> {
  const latitude = POLAR_NO_DATA_INNER_LATITUDE * (pole === 'north' ? 1 : -1)
  const coordinates: PolarCoordinate[] = []

  for (let longitude = -180; longitude <= 180; longitude += POLAR_NO_DATA_LONGITUDE_STEP) {
    coordinates.push([longitude, latitude])
  }

  return {
    type: 'Feature',
    properties: { pole },
    geometry: {
      type: 'LineString',
      coordinates,
    },
  }
}
