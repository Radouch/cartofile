import type { Feature, Geometry } from 'geojson'
import type { CircleLayerSpecification, LineLayerSpecification, StyleSpecification } from 'maplibre-gl'

import { EDIT_RENDER_KEY, matchingRule } from '../editing/featureData'
import { geometryKind } from '../editing/geometry'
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

/** Queries can return just the piece of a feature in a vector tile. Recover the full GeoJSON shape. */
export function findSelectionGeometry(data: GeoJSON.GeoJSON, selection: FeatureSelectionV1): Geometry | undefined {
  const features = data.type === 'FeatureCollection' ? data.features : data.type === 'Feature' ? [data] : []
  const kind = geometryKind(selection.geometry as Geometry)
  const candidates = features.filter((feature) => {
    if (geometryKind(feature.geometry) !== kind) return false
    const editKey = feature.properties?.[EDIT_RENDER_KEY]
    if (editKey != null && String(editKey) === selection.featureId) return true
    if (selection.linkId !== undefined) return feature.id != null && String(feature.id) === selection.linkId
    const props = feature.properties ?? {}
    const keys = Object.keys(props)
    return keys.length === Object.keys(selection.properties).length && keys.every((key) => {
      const value: unknown = props[key]
      const selected = selection.properties[key]
      return value === selected || (value !== null && typeof value === 'object' &&
        JSON.stringify(value) === (typeof selected === 'string' ? selected : JSON.stringify(selected)))
    })
  })
  return candidates.length === 1 ? candidates[0]?.geometry : undefined
}
