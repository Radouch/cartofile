import type { Feature, Geometry } from 'geojson'
import type { CircleLayerSpecification, LineLayerSpecification, StyleSpecification } from 'maplibre-gl'

import { EDIT_RENDER_KEY, matchingRule } from '../editing/featureData'
import { geometryKind, nearestPosition } from '../editing/geometry'
import { linkableFeatureId } from '../mapUrl'
import type { FeatureSelectionV1, ResolvedFeatureLayerV2 } from '../types'

export const SELECTION_SOURCE_ID = 'cartofile-selection'
const dark = '#17231f'
const light = '#ffffff'

const pointLayers = ['outer', 'inner'].map((name) => `${SELECTION_SOURCE_ID}-point-${name}`)
export const selectionPointLayerIds: readonly string[] = pointLayers

export function addFeatureSelectionStyle(style: StyleSpecification): void {
  style.sources[SELECTION_SOURCE_ID] = {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  }
  const rings: CircleLayerSpecification[] = pointLayers.map((id, index) => ({
    id, type: 'circle', source: SELECTION_SOURCE_ID,
    filter: ['==', ['geometry-type'], 'Point'],
    paint: {
      'circle-radius': ['+', ['number', ['get', 'radius']], index === 0 ? 2 : 0],
      'circle-color': light,
      'circle-opacity': 0,
      'circle-stroke-color': index === 0 ? dark : light,
      'circle-stroke-width': 2,
      'circle-stroke-opacity': 1,
      'circle-translate-anchor': 'viewport',
      'circle-pitch-alignment': 'viewport',
      'circle-pitch-scale': 'viewport',
    },
  }))
  const edges: LineLayerSpecification[] = ['outer', 'inner'].map((name, index) => ({
    id: `${SELECTION_SOURCE_ID}-edge-${name}`, type: 'line', source: SELECTION_SOURCE_ID,
    filter: ['in', ['geometry-type'], ['literal', ['LineString', 'Polygon']]],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-gap-width': ['number', ['get', 'gap']],
      'line-width': index === 0 ? 4 : 2,
      'line-color': index === 0 ? dark : light,
    },
  }))
  style.layers.push(...edges, ...rings)
}

type ImageSize = { width: number; height: number }
export interface SelectionMark {
  readonly feature: Feature
  readonly translate: [number, number]
}

export function createSelectionMark(
  selection: FeatureSelectionV1,
  geometry: Geometry,
  layer: ResolvedFeatureLayerV2,
  iconSize: (ruleId: string) => ImageSize | undefined,
): SelectionMark | undefined {
  const kind = geometryKind(geometry)
  if (!kind) return
  const styleRule = matchingRule(layer, selection.properties, kind)
  if (!styleRule) return
  const { style } = styleRule
  let translate: [number, number] = [0, 0]
  let radius = 0
  let gap = 0
  switch (style.type) {
    case 'circle':
      radius = style.radius + (style.strokeWidth ?? 0) + 2
      break
    case 'icon': {
      const image = iconSize(styleRule.id) ?? { width: 32, height: 32 }
      const scale = style.size ?? 1
      const w = image.width * scale
      const h = image.height * scale
      radius = Math.hypot(w, h) / 2 + 2
      if (style.anchor === 'top') translate = [0, h / 2]
      if (style.anchor === 'bottom') translate = [0, -h / 2]
      if (style.anchor === 'left') translate = [w / 2, 0]
      if (style.anchor === 'right') translate = [-w / 2, 0]
      break
    }
    case 'line':
      gap = style.width
      break
    case 'fill':
      gap = style.outlineWidth ?? 1
      break
  }
  return {
    feature: { type: 'Feature', geometry, properties: { radius, gap } },
    translate,
  }
}

/**
 * Finds the feature of the source data that a selection stands for. A clicked feature comes from a map tile: its
 * geometry is clipped and less precise, and MapLibre keeps only numeric ids, so a text id arrives as another number.
 * The properties therefore decide, and the reported id only tells apart features with the same properties.
 */
export function findSelectionFeature(data: GeoJSON.GeoJSON, selection: FeatureSelectionV1): Feature | undefined {
  const features = data.type === 'FeatureCollection' ? data.features : data.type === 'Feature' ? [data] : []
  const kind = geometryKind(selection.geometry as Geometry)
  const sameKind = features.filter((feature) => geometryKind(feature.geometry) === kind)
  const only = (candidates: readonly Feature[]) => candidates.length === 1 ? candidates[0] : undefined

  const edited = sameKind.filter((feature) => {
    const editKey: unknown = feature.properties?.[EDIT_RENDER_KEY]
    return editKey != null && String(editKey) === selection.featureId
  })
  if (edited.length) return only(edited)
  const hasId = (id: string) => (feature: Feature) => feature.id != null && String(feature.id) === id
  if (selection.linkId !== undefined) return only(sameKind.filter(hasId(selection.linkId)))

  const matching = sameKind.filter((feature) => sameProperties(feature.properties ?? {}, selection.properties))
  if (matching.length) return only(matching) ?? only(matching.filter(hasId(selection.featureId)))
  // The reported id can be trusted alone only when no feature has an id that MapLibre changes.
  return features.every(({ id }) => id == null || String(Number(id)) === String(id))
    ? only(sameKind.filter(hasId(selection.featureId)))
    : undefined
}

/** Map tiles leave out empty properties and turn lists and objects into JSON text. */
function sameProperties(source: Readonly<Record<string, unknown>>, rendered: Readonly<Record<string, unknown>>): boolean {
  const filled = (properties: Readonly<Record<string, unknown>>) =>
    Object.keys(properties).filter((key) => properties[key] !== null && properties[key] !== undefined)
  const keys = filled(source)
  return keys.length === filled(rendered).length && keys.every((key) => {
    const value = source[key]
    const selected = rendered[key]
    return value === selected || (typeof value === 'object' &&
      JSON.stringify(value) === (typeof selected === 'string' ? selected : JSON.stringify(selected)))
  })
}

/** Completes a selection with the exact geometry, a place on it for the popup, and an id that works in a link. */
export function resolveSelection(data: GeoJSON.GeoJSON, selection: FeatureSelectionV1): FeatureSelectionV1 | undefined {
  const feature = findSelectionFeature(data, selection)
  if (!feature) return undefined
  const features = data.type === 'FeatureCollection' ? data.features : [feature]
  const id = linkableFeatureId(feature.id)
  const unique = id !== undefined && features.filter((other) => linkableFeatureId(other.id) === id).length === 1
  const linkId = selection.linkId ?? (unique && feature.properties?.[EDIT_RENDER_KEY] === undefined ? id : undefined)
  return {
    ...selection,
    linkId,
    geometry: feature.geometry,
    anchor: nearestPosition(feature.geometry, selection.anchor) ?? selection.anchor,
    fromSource: true,
  }
}
