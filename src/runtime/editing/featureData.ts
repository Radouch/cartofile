import type { FeatureCollection, Geometry, Position } from 'geojson'
import type { FeatureGeometryClassV1, ResolvedFeatureLayerV2 } from '../types'
import { geometryKind } from './geometry'
import type {
  EditableCollection, EditableFeature, EditingChoice, EditRequest, GeometryFeature, JsonObject, PointFeature,
} from './types'

export const EDIT_RENDER_KEY = '__emcKey'
export const MERCATOR_LATITUDE_LIMIT = 85.051129
export type Coordinates = [longitude: number, latitude: number]
export type RenderedEditableCollection = FeatureCollection<Geometry, JsonObject | null>

export function featureKey(id: EditableFeature['id']): string | undefined {
  if (typeof id === 'string' && id.trim() !== '' || typeof id === 'number' && Number.isFinite(id)) {
    return JSON.stringify([typeof id, id])
  }
  return undefined
}

export function isMercatorPosition(longitude: number | undefined, latitude: number | undefined): boolean {
  return longitude !== undefined && Number.isFinite(longitude) && Math.abs(longitude) <= 180 &&
    latitude !== undefined && Number.isFinite(latitude) && Math.abs(latitude) <= MERCATOR_LATITUDE_LIMIT
}

export function isEditablePoint(feature: EditableFeature): feature is PointFeature {
  if (feature.geometry?.type !== 'Point' || !Array.isArray(feature.geometry.coordinates)) return false
  const [longitude, latitude] = feature.geometry.coordinates
  return isMercatorPosition(longitude, latitude)
}

/** True for a feature whose geometry the editor can read: points, lines and areas, also multi-part, on the map. */
export function isEditableFeature(feature: EditableFeature): feature is GeometryFeature {
  const geometry = feature.geometry
  if (!geometry || !('coordinates' in geometry) || !Array.isArray(geometry.coordinates)) return false
  const position = (value: unknown): boolean => Array.isArray(value) && value.length >= 2 &&
    typeof value[0] === 'number' && typeof value[1] === 'number' && isMercatorPosition(value[0], value[1])
  const line = (value: unknown, minimum: number): boolean =>
    Array.isArray(value) && value.length >= minimum && value.every(position)
  const area = (value: unknown): boolean => Array.isArray(value) && value.length > 0 &&
    value.every((ring) => line(ring, 4) && samePosition(ring[0], ring[ring.length - 1]))
  const parts = (value: unknown, check: (part: unknown) => boolean): boolean =>
    Array.isArray(value) && value.length > 0 && value.every(check)
  switch (geometry.type) {
    case 'Point': return position(geometry.coordinates)
    case 'MultiPoint': return parts(geometry.coordinates, position)
    case 'LineString': return line(geometry.coordinates, 2)
    case 'MultiLineString': return parts(geometry.coordinates, (part) => line(part, 2))
    case 'Polygon': return area(geometry.coordinates)
    case 'MultiPolygon': return parts(geometry.coordinates, area)
    default: return false
  }
}

function samePosition(left: Position, right: Position | undefined): boolean {
  return !!right && left[0] === right[0] && left[1] === right[1]
}

/** True when one of the layer's style rules draws the feature. */
export function matchesLayer(feature: GeometryFeature, layer: ResolvedFeatureLayerV2): boolean {
  const kind = geometryKind(feature.geometry)
  return layer.styles.some(({ geometry, match }) => {
    if (geometry !== kind) return false
    if (!match) return true
    return match.values.some((value) => value === feature.properties?.[match.property])
  })
}

/** The kinds of geometry the layer has style rules for, in the order points, lines, areas. */
export function layerKinds(layer: ResolvedFeatureLayerV2): FeatureGeometryClassV1[] {
  return (['Point', 'LineString', 'Polygon'] as const).filter((kind) => layer.styles.some(({ geometry }) => geometry === kind))
}

/** Rounds a coordinate chosen on the map to 5 decimals, about 1 m. */
export function roundCoordinate(value: number): number {
  return Number(value.toFixed(5))
}

const NUMBER = '([+-]?\\d+(?:\\.\\d+)?)\\s*°?'
const PART = '(?:([NSEW])\\s*' + NUMBER + '|' + NUMBER + '(?:\\s*([NSEW]))?)'
const COORDINATE_PAIR = new RegExp('^\\s*' + PART + '(?:\\s*[,;]\\s*|\\s+|(?<=[NSEW°]))' + PART + '\\s*$', 'i')

/**
 * Reads a "latitude, longitude" pair typed or pasted by a person, such as
 * "50.0875, 14.4213", "50.0875 14.4213" or "50.0875° N, 14.4213° E".
 * Hemisphere letters may also put longitude first.
 */
export function parseCoordinates(text: string): Coordinates | undefined {
  const match = COORDINATE_PAIR.exec(text)
  if (!match) return undefined
  const read = (prefix?: string, prefixed?: string, plain?: string, suffix?: string) => {
    const letter = (prefix ?? suffix)?.toUpperCase()
    const magnitude = Number(prefixed ?? plain)
    const value = letter === 'S' || letter === 'W' ? -Math.abs(magnitude) : magnitude
    const axis = letter === 'N' || letter === 'S' ? 'lat' as const : letter ? 'lng' as const : undefined
    return { value, axis }
  }
  let first = read(match[1], match[2], match[3], match[4])
  let second = read(match[5], match[6], match[7], match[8])
  if (first.axis === 'lng' || second.axis === 'lat') [first, second] = [second, first]
  if (first.axis === 'lng' || second.axis === 'lat') return undefined
  return isMercatorPosition(second.value, first.value) ? [second.value, first.value] : undefined
}

export function formatCoordinates(longitude: string | number, latitude: string | number): string {
  return String(latitude) + ', ' + String(longitude)
}

/** Lists the property values that give a feature one of the layer's styles, labelled from its legend. */
export function layerChoices(layer: ResolvedFeatureLayerV2, kind: FeatureGeometryClassV1 = 'Point'): EditingChoice[] {
  const choices: EditingChoice[] = []
  for (const rule of layer.styles) {
    if (rule.geometry !== kind || !rule.match) continue
    const legend = layer.legend.find((entry) => entry.ruleId === rule.id)?.label
    const { image, color } = ruleSymbol(rule.style)
    for (const value of rule.match.values) {
      if (choices.some((choice) => choice.property === rule.match!.property && choice.value === value)) continue
      const label = !legend ? String(value) : rule.match.values.length > 1 ? legend + ' (' + String(value) + ')' : legend
      choices.push({
        property: rule.match.property, value, label,
        ...(image ? { image } : {}), ...(color ? { color } : {}),
      })
    }
  }
  return choices
}

/** The style rule that draws a feature of this kind with these properties in the layer. */
export function matchingRule(layer: ResolvedFeatureLayerV2, properties: Readonly<Record<string, unknown>> | null, kind: FeatureGeometryClassV1 = 'Point') {
  return layer.styles.find(({ geometry, match }) => geometry === kind &&
    (!match || match.values.some((value) => value === properties?.[match.property])))
}

/** Finds the symbol or color a feature would get in the layer, so the editor can draw it while it changes. */
export function pointSymbol(
  layer: ResolvedFeatureLayerV2,
  properties: JsonObject | null,
  kind: FeatureGeometryClassV1 = 'Point',
): { readonly image?: string; readonly color?: string } | undefined {
  const rule = matchingRule(layer, properties, kind)
  if (!rule) return undefined
  const symbol = ruleSymbol(rule.style)
  return symbol.image || symbol.color ? symbol : undefined
}

function ruleSymbol(style: ResolvedFeatureLayerV2['styles'][number]['style']): { image?: string; color?: string } {
  switch (style.type) {
    case 'icon': return { image: style.image, color: style.fallback.color }
    case 'circle':
    case 'line': return { color: style.color }
    case 'fill': return { color: style.outlineColor ?? style.color }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function readFeatureCollection(value: unknown): EditableCollection {
  if (!isRecord(value) || value.type !== 'FeatureCollection' || !Array.isArray(value.features)) {
    throw new Error('Expected a GeoJSON FeatureCollection.')
  }
  for (const feature of value.features) {
    if (!isRecord(feature) || feature.type !== 'Feature' ||
        (feature.geometry !== null && (!isRecord(feature.geometry) || typeof feature.geometry.type !== 'string')) ||
        (feature.properties !== null && !isRecord(feature.properties))) {
      throw new Error('Expected valid GeoJSON Feature objects.')
    }
    if (isRecord(feature.properties) && Object.hasOwn(feature.properties, EDIT_RENDER_KEY)) {
      throw new Error('GeoJSON contains the reserved property ' + EDIT_RENDER_KEY + '.')
    }
  }
  return value as unknown as EditableCollection
}

/** The features the editor can find by a unique ID. Features that share an ID are left out. */
export function featureIndex(collection: EditableCollection): ReadonlyMap<string, GeometryFeature> {
  const points = new Map<string, GeometryFeature>()
  const seen = new Set<string>()
  for (const feature of collection.features) {
    const key = featureKey(feature.id)
    if (!key) continue
    if (seen.has(key)) {
      points.delete(key)
      continue
    }
    seen.add(key)
    if (isEditableFeature(feature)) points.set(key, feature)
  }
  return points
}

export function renderFeatureCollection(collection: EditableCollection): RenderedEditableCollection {
  const features: RenderedEditableCollection['features'] = []
  for (const { geometry, properties, ...feature } of collection.features) {
    if (!geometry) continue
    const key = featureKey(feature.id)
    features.push({ ...feature, geometry, properties: key ? { ...properties, [EDIT_RENDER_KEY]: key } : properties })
  }
  return { ...collection, features }
}

export function applyFeatureChange(
  collection: EditableCollection,
  request: EditRequest,
  feature: GeometryFeature | null,
): EditableCollection {
  if (request.operation !== 'delete') {
    if (!feature || !featureKey(feature.id) || !isEditableFeature(feature) ||
        (feature.properties && Object.hasOwn(feature.properties, EDIT_RENDER_KEY))) {
      throw new Error('The integration returned an invalid geometry or feature ID.')
    }
  }
  if (request.operation === 'create') {
    if (collection.features.some((current) => current.id === feature!.id)) {
      throw new Error('The integration returned a duplicate feature ID.')
    }
    const result = { ...collection, features: [...collection.features, feature!] }
    delete result.bbox
    return result
  }

  const key = featureKey(request.before.id)
  if (!key || !featureIndex(collection).has(key)) throw new Error('The feature is no longer uniquely identified.')
  const features = collection.features.slice()
  const index = features.findIndex((current) => featureKey(current.id) === key)
  if (request.operation === 'delete') {
    if (feature !== null) throw new Error('The integration did not confirm deletion.')
    features.splice(index, 1)
  } else {
    if (feature!.id !== request.before.id) throw new Error('The integration changed an existing feature ID.')
    features[index] = feature!
  }
  const result = { ...collection, features }
  if (feature === null ||
      JSON.stringify(feature.geometry.coordinates) !== JSON.stringify(request.before.geometry.coordinates)) {
    delete result.bbox
  }
  return result
}
