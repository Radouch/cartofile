import { MERCATOR_LATITUDE_LIMIT, matchingRule, readFeatureCollection } from './editing/featureData'
import { anchorOf, geometryKind } from './editing/geometry'
import type { FeatureSelectionV1, InitialView, ResolvedFeatureLayerV2 } from './types'

interface LinkedFeature {
  layerId: string
  id: string
  anchor?: InitialView['center']
}

interface LinkedLayers {
  base: string
  overlays: string[]
  features: string[]
}

export interface MapUrlState {
  view?: InitialView
  feature?: LinkedFeature
  layers?: LinkedLayers
  /** Whether the grid is shown, when it differs from the presentation profile. */
  grid?: boolean
}

const keys = { view: 'cf-view', feature: 'cf-feature', layers: 'cf-layers', grid: 'cf-grid' } as const
const validId = (id: unknown): id is string =>
  typeof id === 'string' && id.trim().length > 0 && id.length <= 256
const idList = (ids: unknown): ids is string[] => Array.isArray(ids) && ids.every(validId)
const inRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max

function coordinates(lng: unknown, lat: unknown, maxLat = 90): InitialView['center'] | undefined {
  return inRange(lng, -180, 180) && inRange(lat, -maxLat, maxLat) ? [lng, lat] : undefined
}

function readTuple(url: URL, name: string): unknown[] {
  try {
    const raw = url.searchParams.get(name)
    if (!raw || raw.length > 8192) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function readMapUrl(url: URL): MapUrlState {
  const [lng, lat, zoom, projection] = readTuple(url, keys.view)
  const center = coordinates(lng, lat, projection === 'mercator' ? MERCATOR_LATITUDE_LIMIT : 90)
  const view: InitialView | undefined = center && inRange(zoom, -2, 22) && (projection === 'mercator' || projection === 'globe')
    ? { center, zoom, projection } : undefined
  const [layerId, id, x, y] = readTuple(url, keys.feature)
  const feature = validId(layerId) && validId(id) ? { layerId, id, anchor: coordinates(x, y) } : undefined
  const [base, overlays, features] = readTuple(url, keys.layers)
  const layers = validId(base) && idList(overlays) && idList(features) ? { base, overlays, features } : undefined
  const grid = url.searchParams.get(keys.grid)
  return { view, feature, layers, grid: grid === 'on' ? true : grid === 'off' ? false : undefined }
}

const round = (n: number, digits = 6) => Number(n.toFixed(digits))
function encodeCoordinates([lng, lat]: InitialView['center'], maxLat = 90): [number, number] {
  return [round(((lng + 180) % 360 + 360) % 360 - 180), Math.max(-maxLat, Math.min(maxLat, round(lat)))]
}

export function writeMapUrl(url: URL, { view, feature, layers, grid }: MapUrlState): URL {
  const copy = new URL(url)
  const put = (name: string, value: unknown[] | undefined) => {
    if (!value) copy.searchParams.delete(name)
    else copy.searchParams.set(name, JSON.stringify(value))
  }
  put(keys.view, view && [
    ...encodeCoordinates(view.center, view.projection === 'mercator' ? MERCATOR_LATITUDE_LIMIT : 90),
    round(view.zoom, 3), view.projection,
  ])
  put(keys.feature, feature && [feature.layerId, feature.id, ...(feature.anchor ? encodeCoordinates(feature.anchor) : [])])
  put(keys.layers, layers && [layers.base, layers.overlays, layers.features])
  if (grid === undefined) copy.searchParams.delete(keys.grid)
  else copy.searchParams.set(keys.grid, grid ? 'on' : 'off')
  return copy
}

export function linkableFeatureId(id: unknown): string | undefined {
  if (validId(id)) return id
  if (typeof id === 'number' && Number.isFinite(id)) return String(id)
}

export async function restoreLinkedFeature(
  layers: readonly ResolvedFeatureLayerV2[],
  feature: LinkedFeature,
  signal: AbortSignal,
): Promise<FeatureSelectionV1 | undefined> {
  const layer = layers.find(({ id }) => id === feature.layerId)
  if (!layer) return
  const response = await fetch(layer.source.data, { signal })
  if (!response.ok) return
  const matches = readFeatureCollection(await response.json()).features.filter((item) => {
    if (linkableFeatureId(item.id) !== feature.id) return false
    const kind = geometryKind(item.geometry)
    return kind && matchingRule(layer, item.properties, kind)
  })
  const item = matches.length === 1 ? matches[0] : undefined
  if (!item?.geometry) return
  const anchor = feature.anchor ?? anchorOf(item.geometry)
  if (!anchor || !coordinates(...anchor)) return
  return { layerId: layer.id, featureId: feature.id, linkId: feature.id, properties: item.properties ?? {}, geometry: item.geometry, anchor }
}
