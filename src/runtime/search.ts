import { matchingRule, type Coordinates } from './editing/featureData'
import { anchorOf, geometryKind, type Bounds } from './editing/geometry'
import type { EditableCollection } from './editing/types'
import { linkableFeatureId } from './mapUrl'
import { renderFeaturePopup } from './featurePopup'
import type { FeatureSelectionV1, ResolvedFeatureLayerV2 } from './types'

export function normalizeSearch(text: string) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
}

export function searchLayer(layer: ResolvedFeatureLayerV2, data: EditableCollection, query: string, locale: string) {
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean)
  const rows: { title: string; detail: string; selection: FeatureSelectionV1; rank: number }[] = []
  if (!terms.length) return rows
  for (const feature of data.features) {
    const kind = geometryKind(feature.geometry)
    if (!feature.geometry || !kind || !matchingRule(layer, feature.properties, kind)) continue
    const properties = feature.properties ?? {}
    const text = normalizeSearch(Object.values(properties).filter(v => typeof v === 'string' || typeof v === 'number').join(' '))
    const anchor = anchorOf(feature.geometry)
    if (!anchor || !anchor.every(Number.isFinite)) continue
    const linkId = linkableFeatureId(feature.id)
    const selection = { layerId: layer.id, featureId: linkId ?? JSON.stringify(feature.geometry), linkId, geometry: feature.geometry, properties, anchor }
    const title = renderFeaturePopup(layer, selection, locale).title
    const name = normalizeSearch(title)
    if (!terms.every(term => name.includes(term) || text.includes(term))) continue
    rows.push({ title, detail: layer.title, selection, rank: name === normalizeSearch(query) ? 0 : name.startsWith(terms[0]!) ? 1 : 2 })
  }
  return rows
}

export interface Place { title: string; detail: string; point: Coordinates; bounds?: Bounds }

export function readPlaces(data: unknown): Place[] {
  if (!data || typeof data !== 'object' || !('features' in data) || !Array.isArray(data.features)) throw new Error('Invalid Photon response')
  const rows: Place[] = []
  for (const item of data.features) {
    const point = item?.geometry?.coordinates
    const p = item?.properties
    if (item?.geometry?.type !== 'Point' || !Array.isArray(point) || !point.every(Number.isFinite) || point.length !== 2 ||
      Math.abs(point[0]) > 180 || Math.abs(point[1]) > 90 || !p) continue
    const title = p.name || [p.street, p.housenumber].filter(Boolean).join(' ')
    if (typeof title !== 'string' || !title) continue
    const detail = [...new Set([p.city, p.state, p.country].filter(v => typeof v === 'string' && v !== title))].join(', ')
    const extent = p.extent
    const bounds: Bounds | undefined = Array.isArray(extent) && extent.length === 4 && extent.every(Number.isFinite)
      ? [extent[0], extent[3], extent[2], extent[1]] : undefined
    rows.push({ title, detail, point: [point[0], point[1]], ...(bounds ? { bounds } : {}) })
  }
  return rows
}
