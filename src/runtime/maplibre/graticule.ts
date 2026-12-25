import type { Feature, FeatureCollection, LineString } from 'geojson'
import type { GeoJSONSourceSpecification, LayerSpecification } from 'maplibre-gl'

import type { MapProjection } from '../types'

export const GRATICULE_SOURCE_ID = '__emc-graticule-source'
export const GRATICULE_LAYER_IDS = ['__emc-graticule-casing', '__emc-graticule-line', '__emc-graticule-label'] as const

const DEGREE = 3600
/** Allowed spacing in seconds of arc, from one second to 30 degrees. */
const STEPS = [1, 5, 10, 30, 60, 120, 300, 600, 1800, DEGREE, 2 * DEGREE, 5 * DEGREE, 10 * DEGREE, 30 * DEGREE]
const MINIMUM_SPACING_PX = 90
/** Map tiles end here, on the globe as well. */
const LATITUDE_LIMIT = 85
const RADIANS = Math.PI / 180

export interface GraticuleView {
  readonly center: readonly [longitude: number, latitude: number]
  readonly zoom: number
  readonly projection: MapProjection
  readonly width: number
  readonly height: number
}

interface Box {
  readonly west: number
  readonly east: number
  readonly south: number
  readonly north: number
}

export interface Graticule {
  readonly longitudeStep: number
  readonly latitudeStep: number
  /** The part of the world, in degrees, that has lines. */
  readonly box: Box
  readonly data: FeatureCollection<LineString, { label: string }>
}

/** Both projections use the same scale at the center of the map. Away from the equator parallels are farther apart. */
function pixelsPerDegree({ center, zoom }: GraticuleView): readonly [longitude: number, latitude: number] {
  const longitude = 512 * 2 ** zoom / 360
  return [longitude, longitude / Math.max(0.1, Math.cos(center[1] * RADIANS))]
}

function stepFor(pixels: number): number {
  return STEPS.find((step) => step / DEGREE * pixels >= MINIMUM_SPACING_PX) ?? 30 * DEGREE
}

/** The visible area, enlarged by the factor. A view of a large part of the world gets the whole world. */
function boxAround(view: GraticuleView, factor: number): Box {
  const [x, y] = pixelsPerDegree(view)
  const halfHeight = view.height / 2 / y * factor
  const farthest = Math.min(89, Math.abs(view.center[1]) + halfHeight)
  // Meridians come together towards the poles of the globe, so the same width holds more of them.
  const convergence = view.projection === 'globe' ? Math.cos(view.center[1] * RADIANS) / Math.cos(farthest * RADIANS) : 1
  const halfWidth = view.width / 2 / x * factor * Math.max(1, convergence)
  const poleInView = view.projection === 'globe' && farthest >= 89
  const world = halfWidth >= 90 || halfHeight >= 45 || poleInView
  const [lng, lat] = view.center
  return {
    west: world ? -180 : lng - halfWidth,
    east: world ? 180 : lng + halfWidth,
    south: world ? -LATITUDE_LIMIT : Math.max(-LATITUDE_LIMIT, lat - halfHeight),
    north: world ? LATITUDE_LIMIT : Math.min(LATITUDE_LIMIT, lat + halfHeight),
  }
}

/** True when the lines have the right spacing for the view and reach beyond its edges. */
export function graticuleCovers({ longitudeStep, latitudeStep, box }: Graticule, view: GraticuleView): boolean {
  const [x, y] = pixelsPerDegree(view)
  if (stepFor(x) !== longitudeStep || stepFor(y) !== latitudeStep) return false
  const needed = boxAround(view, 1)
  const world = box.east - box.west >= 360
  return (world || (needed.west >= box.west && needed.east <= box.east)) &&
    needed.south >= box.south && needed.north <= box.north
}

export function createGraticule(view: GraticuleView): Graticule {
  const [x, y] = pixelsPerDegree(view)
  const longitudeStep = stepFor(x)
  const latitudeStep = stepFor(y)
  const box = boxAround(view, 2)
  const world = box.east - box.west >= 360
  const features: Feature<LineString, { label: string }>[] = []
  const add = (label: string, coordinates: [number, number][]) => {
    features.push({ type: 'Feature', properties: { label }, geometry: { type: 'LineString', coordinates } })
  }

  // The lines are counted in whole seconds, so repeated adding never shifts them.
  const meridians = multiples(box.west, box.east, longitudeStep)
  for (const seconds of meridians) {
    if (world && seconds === 180 * DEGREE) continue
    const lng = seconds / DEGREE
    add(formatAngle(seconds, 'E', 'W'), between(box.south, box.north).map((lat) => [lng, lat]))
  }
  for (const seconds of multiples(box.south, box.north, latitudeStep)) {
    const lat = seconds / DEGREE
    add(formatAngle(seconds, 'N', 'S'), between(box.west, box.east).map((lng) => [lng, lat]))
  }
  return { longitudeStep, latitudeStep, box, data: { type: 'FeatureCollection', features } }
}

function multiples(from: number, to: number, step: number): number[] {
  const first = Math.ceil(from * DEGREE / step)
  const last = Math.floor(to * DEGREE / step)
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => (first + index) * step)
}

/** Both ends and points at most five degrees apart, so that a line can follow the curve of the globe. */
function between(from: number, to: number): number[] {
  const parts = Math.max(1, Math.ceil((to - from) / 5))
  return Array.from({ length: parts + 1 }, (_, index) => from + (to - from) * index / parts)
}

export function formatAngle(seconds: number, positive: string, negative: string): string {
  // Longitudes east and west of the antimeridian continue in the other hemisphere.
  const half = 180 * DEGREE
  const wrapped = Math.abs(seconds) > half ? ((seconds + half) % (2 * half) + 2 * half) % (2 * half) - half : seconds
  const size = Math.abs(wrapped)
  const minutes = Math.floor(size % DEGREE / 60)
  const rest = size % 60
  const parts = [Math.floor(size / DEGREE) + '°']
  if (minutes || rest) parts.push(minutes + '′')
  if (rest) parts.push(rest + '″')
  if (size !== 0 && size !== half) parts.push(wrapped < 0 ? negative : positive)
  return parts.join(' ')
}

export function createGraticuleSource(graticule: Graticule | undefined): GeoJSONSourceSpecification {
  return { type: 'geojson', data: graticule?.data ?? { type: 'FeatureCollection', features: [] }, tolerance: 0 }
}

/** A light edge keeps the thin dark lines visible over dark base maps. */
export function createGraticuleLayers(visible: boolean): LayerSpecification[] {
  const visibility = visible ? 'visible' : 'none'
  return [
    {
      id: GRATICULE_LAYER_IDS[0], type: 'line', source: GRATICULE_SOURCE_ID, layout: { visibility },
      paint: { 'line-color': '#ffffff', 'line-width': 2.5, 'line-opacity': 0.45 },
    },
    {
      id: GRATICULE_LAYER_IDS[1], type: 'line', source: GRATICULE_SOURCE_ID, layout: { visibility },
      paint: { 'line-color': '#17231f', 'line-width': 1, 'line-opacity': 0.6 },
    },
    {
      // The style has no glyphs, so the map draws the text with a font of the reader's device.
      id: GRATICULE_LAYER_IDS[2], type: 'symbol', source: GRATICULE_SOURCE_ID,
      layout: {
        visibility, 'symbol-placement': 'line', 'symbol-spacing': 350,
        'text-field': ['get', 'label'], 'text-size': 12, 'text-offset': [0, -0.75],
      },
      paint: { 'text-color': '#17231f', 'text-halo-color': '#ffffff', 'text-halo-width': 1.75 },
    },
  ]
}
