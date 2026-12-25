import type { Geometry } from 'geojson'
import type { StyleSpecification } from 'maplibre-gl'
import { describe, expect, it } from 'vitest'

import { addFeatureSelectionStyle, createSelectionMark, findSelectionFeature, resolveSelection, SELECTION_SOURCE_ID } from '@/runtime/maplibre/featureSelectionStyle'
import type { FeatureSelectionV1, FeatureStyleRuleV1, ResolvedFeatureLayerV2 } from '@/runtime/types'

const selection = (geometry: Geometry): FeatureSelectionV1 => ({
  anchor: [1, 2], layerId: 'sample', featureId: 'id-1', linkId: 'id-1', properties: {}, geometry,
})
const layerWith = (rule: FeatureStyleRuleV1): ResolvedFeatureLayerV2 => ({
  id: 'sample', title: 'Sample', localizedTitle: { en: 'Sample' }, styles: [rule], legend: [],
  source: { id: 'sample', type: 'geojson', data: './sample.geojson', attribution: 'Sample' },
  popup: { id: 'sample', title: { field: 'properties.title', format: 'localized' }, labels: {}, nodes: [] },
})
const point: Geometry = { type: 'Point', coordinates: [1, 2] }
const line: Geometry = { type: 'LineString', coordinates: [[1, 2], [3, 4]] }
const area: Geometry = { type: 'Polygon', coordinates: [[[1, 2], [3, 4], [3, 2], [1, 2]]] }

describe('feature selection marks', () => {
  it('uses two contrasting strokes with a transparent interior and no second fill', () => {
    const style: StyleSpecification = { version: 8, sources: {}, layers: [] }
    addFeatureSelectionStyle(style)
    expect(style.sources[SELECTION_SOURCE_ID]).toMatchObject({ type: 'geojson', data: { features: [] } })
    expect(style.layers.map(({ type }) => type)).toEqual(['line', 'line', 'circle', 'circle'])
    expect(style.layers[0]).toMatchObject({ paint: { 'line-gap-width': ['number', ['get', 'gap']], 'line-color': '#17231f' } })
    expect(style.layers[1]).toMatchObject({ paint: { 'line-color': '#ffffff' } })
    for (const layer of style.layers.slice(2)) expect(layer).toMatchObject({ paint: { 'circle-opacity': 0, 'circle-stroke-opacity': 1 } })
  })

  it('sizes circular and anchored icons by the footprint of the original symbol', () => {
    const fallback = { type: 'circle' as const, radius: 5, strokeWidth: 2, color: '#b33' }
    const circle = layerWith({ id: 'circle', geometry: 'Point', style: fallback })
    expect(createSelectionMark(selection(point), point, circle, () => undefined))
      .toMatchObject({ feature: { properties: { radius: 9 } }, translate: [0, 0] })
    const icon = layerWith({ id: 'icon', geometry: 'Point', style: { type: 'icon', image: 'star.svg', size: 2, anchor: 'bottom', fallback } })
    const mark = createSelectionMark(selection(point), point, icon, () => ({ width: 18, height: 24 }))
    expect(mark).toMatchObject({ feature: { properties: { radius: 32 } }, translate: [0, -24] })
  })

  it('leaves room for an existing line or polygon boundary without painting over it', () => {
    const route = layerWith({ id: 'route', geometry: 'LineString', style: { type: 'line', color: '#520', width: 6 } })
    const district = layerWith({ id: 'district', geometry: 'Polygon', style: { type: 'fill', color: '#250', outlineColor: '#111', outlineWidth: 3 } })
    expect(createSelectionMark(selection(line), line, route, () => undefined)).toMatchObject({ feature: { geometry: line, properties: { gap: 6 } } })
    expect(createSelectionMark(selection(area), area, district, () => undefined)).toMatchObject({ feature: { geometry: area, properties: { gap: 3 } } })
  })

  it('recovers the whole source geometry by ID instead of outlining a clipped tile piece', () => {
    const full: Geometry = { type: 'LineString', coordinates: [[0, 0], ...line.coordinates, [7, 9]] }
    const feature = { type: 'Feature' as const, id: 'id-1', properties: {}, geometry: full }
    expect(findSelectionFeature({ type: 'FeatureCollection', features: [feature] }, selection(line))?.geometry).toEqual(full)
    expect(findSelectionFeature({ type: 'FeatureCollection', features: [feature, feature] }, selection(line))).toBeUndefined()
  })

  describe('a clicked feature, with the id and properties a map tile reports', () => {
    const camp = (id: string | number | undefined, name: string, coordinates: number[]) => ({
      type: 'Feature' as const, ...(id === undefined ? {} : { id }),
      properties: { name, note: null, links: [{ url: 'https://example.test' }] }, geometry: { type: 'Point' as const, coordinates },
    })
    const clicked = (featureId: string, name: string): FeatureSelectionV1 => ({
      layerId: 'sample', featureId, anchor: [1.01, 2.01], geometry: { type: 'Point', coordinates: [1.001, 2.001] },
      properties: { name, links: JSON.stringify([{ url: 'https://example.test' }]) },
    })
    const resolve = (features: ReturnType<typeof camp>[], selected: FeatureSelectionV1) =>
      resolveSelection({ type: 'FeatureCollection', features }, selected)

    it('finds a text id that MapLibre reported as 0, with the exact place', () => {
      const features = [camp('camp-1', 'A', [1, 2]), camp('camp-2', 'B', [3, 4])]
      expect(resolve(features, clicked('0', 'A'))).toMatchObject({
        linkId: 'camp-1', featureId: '0', anchor: [1, 2], geometry: { coordinates: [1, 2] }, fromSource: true,
      })
    })

    it('keeps numeric ids, including 0', () => {
      const features = [camp(0, 'A', [1, 2]), camp(5, 'A', [3, 4])]
      expect(resolve(features, clicked('0', 'A'))).toMatchObject({ linkId: '0', geometry: { coordinates: [1, 2] } })
      expect(resolve(features, clicked('5', 'A'))).toMatchObject({ linkId: '5', geometry: { coordinates: [3, 4] } })
    })

    it('never guesses between equal features and never links an id that is missing or shared', () => {
      expect(resolve([camp('a', 'A', [1, 2]), camp('b', 'A', [3, 4])], clicked('0', 'A'))).toBeUndefined()
      expect(resolve([camp(undefined, 'A', [1, 2])], clicked('0', 'A'))?.linkId).toBeUndefined()
      expect(resolve([camp('same', 'A', [1, 2]), camp('same', 'B', [3, 4])], clicked('0', 'A'))?.linkId).toBeUndefined()
      expect(resolve([camp(0, 'Changed', [1, 2]), camp('b', 'B', [3, 4])], clicked('0', 'A'))).toBeUndefined()
    })
  })
})
