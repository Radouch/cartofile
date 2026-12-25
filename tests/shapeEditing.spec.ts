import { describe, expect, it, vi } from 'vitest'

import { applyFeatureChange, featureKey, layerChoices } from '@/runtime/editing/featureData'
import { loadFeatureEditor } from '@/runtime/editing/featureEditor'
import {
  distanceInMeters,
  greatCircle,
  isShapeEditable,
  nearestPosition,
  pathLength,
  ringArea,
  ringCrossesItself,
  shapeGeometry,
  shapeVertices,
} from '@/runtime/editing/geometry'
import type { EditableCollection, EditRequest, EditResult } from '@/runtime/editing/types'
import type { ResolvedFeatureLayerV2 } from '@/runtime/types'

const source = { id: 'shapes', type: 'geojson' as const, data: './shapes.geojson', attribution: 'Sample data' }
const popup = { id: 'shape', title: { field: 'properties.title', format: 'localized' as const }, labels: {}, nodes: [] }
const routes: ResolvedFeatureLayerV2 = {
  id: 'routes', title: 'Routes', localizedTitle: { en: 'Routes' }, source, popup,
  styles: [{
    id: 'route', geometry: 'LineString', match: { property: 'category', values: ['route'] },
    style: { type: 'line', color: '#b83b27', width: 3 },
  }],
  legend: [{ id: 'route-entry', ruleId: 'route', label: 'Route', localizedLabel: { en: 'Route' } }],
}
const areas: ResolvedFeatureLayerV2 = {
  id: 'areas', title: 'Areas', localizedTitle: { en: 'Areas' }, source, popup,
  styles: [{
    id: 'area', geometry: 'Polygon', match: { property: 'category', values: ['area'] },
    style: { type: 'fill', color: '#5d8c83', outlineColor: '#216869' },
  }],
  legend: [],
}

function collection(): EditableCollection {
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature', id: 'river', properties: { category: 'route' },
        geometry: { type: 'LineString', coordinates: [[14.39, 50.07], [14.415, 50.078], [14.428, 50.078]] },
      },
      {
        type: 'Feature', id: 'garden', properties: { category: 'area' },
        geometry: { type: 'Polygon', coordinates: [[[14.4, 50.1], [14.43, 50.1], [14.43, 50.12], [14.4, 50.1]]] },
      },
      {
        type: 'Feature', id: 'islands', properties: { category: 'area' },
        geometry: {
          type: 'MultiPolygon',
          coordinates: [[[[14, 50], [14.1, 50], [14.1, 50.1], [14, 50]]], [[[15, 50], [15.1, 50], [15.1, 50.1], [15, 50]]]],
        },
      },
    ],
  }
}

async function setup(submit = vi.fn(async (request: EditRequest): Promise<EditResult> => ({
  status: 'applied', scope: 'local',
  feature: request.operation === 'delete' ? null
    : request.operation === 'create' ? { ...request.after, id: 'new' } : request.after,
}))) {
  const editor = await loadFeatureEditor([routes, areas], {
    intent: 'local',
    loadSourceData: async () => collection(),
    initialProperties: ({ geometryType }) => ({ category: geometryType === 'Polygon' ? 'area' : 'route' }),
    submit,
  }, new AbortController().signal, () => {})
  return { editor, submit }
}

describe('line and area geometry', () => {
  it('measures lines and areas and finds areas that cross themselves', () => {
    expect(pathLength([[0, 0], [1, 0], [1, 1]])).toBeCloseTo(2 * 111195, -1)
    expect(pathLength([[0, 0], [1, 0], [1, 1]], true)).toBeCloseTo(2 * 111195 + 157249, -2)
    expect(ringArea([[0, 0], [0.01, 0], [0.01, 0.01], [0, 0.01]])).toBeCloseTo(1236000, -4)
    expect(ringCrossesItself([[0, 0], [1, 0], [1, 1], [0, 1]])).toBe(false)
    expect(ringCrossesItself([[0, 0], [1, 1], [1, 0], [0, 1]])).toBe(true)
    expect(ringCrossesItself([[0, 0], [2, 0], [1, 0]])).toBe(true)
  })

  it('lists an area ring without its closing vertex and closes it again', () => {
    const polygon = { type: 'Polygon' as const, coordinates: [[[1, 1], [2, 1], [2, 2], [1, 1]]] }
    expect(shapeVertices(polygon)).toEqual([[1, 1], [2, 1], [2, 2]])
    expect(shapeGeometry('Polygon', shapeVertices(polygon))).toEqual(polygon)
    expect(isShapeEditable({ type: 'Polygon', coordinates: [polygon.coordinates[0]!, polygon.coordinates[0]!] })).toBe(false)
  })
})

describe('great circles', () => {
  it('follows the shortest path, with its middle in the middle item', () => {
    const path = greatCircle([-100, 70], [-50, 70])
    const middle = path[(path.length - 1) / 2]!
    expect(middle[0]).toBeCloseTo(-75, 6)
    expect(middle[1]).toBeGreaterThan(71)
    expect(pathLength(path)).toBeCloseTo(distanceInMeters([-100, 70], [-50, 70]), 0)
  })

  it('continues across the antimeridian and copes with equal and opposite places', () => {
    const lngs = greatCircle([170, 10], [195, 10]).map(([lng]) => lng)
    expect(lngs.every((lng, index) => index === 0 || lng > lngs[index - 1]!)).toBe(true)
    expect(lngs.at(-1)).toBe(195)
    expect(greatCircle([5, 5], [5, 5])).toEqual([[5, 5], [5, 5], [5, 5]])
    expect(greatCircle([0, 0], [180, 0]).flat().every(Number.isFinite)).toBe(true)
  })
})

describe('the nearest place on a geometry', () => {
  const square = { type: 'Polygon' as const, coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]] }

  it('uses the point itself, a place on a line, and the edge of an area or its hole', () => {
    expect(nearestPosition({ type: 'Point', coordinates: [1, 2] }, [1.5, 2.5])).toEqual([1, 2])
    expect(nearestPosition({ type: 'MultiPoint', coordinates: [[1, 2], [5, 5]] }, [4, 4])).toEqual([5, 5])
    expect(nearestPosition({ type: 'LineString', coordinates: [[0, 0], [10, 0]] }, [4, 1])).toEqual([4, 0])
    expect(nearestPosition(square, [2, 3])).toEqual([2, 3])
    expect(nearestPosition(square, [12, 0])).toEqual([10, 0])
    expect(nearestPosition(square, [5, 4.5])).toEqual([5, 4])
    expect(nearestPosition({ type: 'Point', coordinates: [] }, [1, 1])).toBeUndefined()
  })

  it('stays in the clicked copy of the world, also across the antimeridian', () => {
    expect(nearestPosition({ type: 'Point', coordinates: [10, 5] }, [370.1, 5])).toEqual([370, 5])
    expect(nearestPosition({ type: 'Point', coordinates: [-179, 5] }, [179.5, 5])).toEqual([181, 5])
  })
})

describe('line and area editing', () => {
  it('keeps the exact coordinates of vertices nobody moved', async () => {
    const long: [number, number][] = [[-91.82596206665039, 74.71716794485988], [-95.50015551249186, 74.27826594703633], [-98.38333333333333, 70.0833333]]
    const editor = await loadFeatureEditor([routes], {
      intent: 'local',
      loadSourceData: async () => ({
        type: 'FeatureCollection',
        features: [{ type: 'Feature', id: 'route', properties: { category: 'route' }, geometry: { type: 'LineString', coordinates: long } }],
      }),
      submit: vi.fn(),
    }, new AbortController().signal, () => {})
    editor.begin('update', 'routes', featureKey('route'))
    const rounded = long.map(([lng, lat]) => [Number(lng.toFixed(9)), Number(lat.toFixed(9))] as [number, number])
    editor.setVertices(rounded)
    expect(editor.shapeChanged.value).toBe(false)
    expect(editor.canUndoStep.value).toBe(false)
    editor.setVertices([rounded[0]!, [-94, 74], ...rounded.slice(1)])
    expect(editor.vertices.value).toEqual([long[0], [-94, 74], long[1], long[2]])
  })

  it('finds lines, areas and multi-part areas, and offers each kind of addition', async () => {
    const { editor } = await setup()
    expect(editor.targets.value.map(({ key, kind }) => [JSON.parse(key)[1], kind])).toEqual([
      ['river', 'LineString'], ['garden', 'Polygon'], ['islands', 'Polygon'],
    ])
    expect(editor.additions.map(({ layer, kind }) => layer.id + ':' + kind)).toEqual(['routes:LineString', 'areas:Polygon'])
    expect(layerChoices(routes, 'LineString')).toEqual([{ property: 'category', value: 'route', label: 'Route', color: '#b83b27' }])
  })

  it('moves, adds and deletes vertices, goes back one step and saves the new line', async () => {
    const { editor, submit } = await setup()
    editor.begin('update', 'routes', featureKey('river'))
    expect(editor.vertices.value).toHaveLength(3)
    // A drag reports many positions and one final one. Back one step undoes the whole drag.
    editor.moveVertex(1, [14.41, 50.0801234], false)
    editor.moveVertex(1, [14.405, 50.0901234], true)
    expect(editor.vertices.value[1]).toEqual([14.405, 50.09012])
    expect(editor.shapeChanged.value).toBe(true)
    editor.setVertices([editor.vertices.value[0]!, [14.4, 50.08], ...editor.vertices.value.slice(1)])
    expect(editor.vertices.value).toHaveLength(4)
    editor.undoStep()
    expect(editor.vertices.value).toHaveLength(3)
    editor.undoStep()
    expect(editor.shapeChanged.value).toBe(false)
    expect(editor.canUndoStep.value).toBe(false)
    editor.deleteVertex(2)
    expect(editor.vertices.value).toHaveLength(2)
    expect(editor.canDeleteVertex()).toBe(false)
    expect(editor.deleteVertex(0)).toBe(false)
    await editor.submit()
    const request = submit.mock.calls[0]![0]
    expect(request.operation).toBe('update')
    expect(request.after?.geometry).toEqual({ type: 'LineString', coordinates: [[14.39, 50.07], [14.415, 50.078]] })
    expect(editor.changeCount.value).toBe(1)
  })

  it('refuses to save an area that crosses itself', async () => {
    const { editor } = await setup()
    editor.begin('update', 'areas', featureKey('garden'))
    editor.setVertices([[14.4, 50.1], [14.43, 50.12], [14.43, 50.1], [14.4, 50.12]])
    expect(editor.shapeProblem.value).toBe('crossesItself')
    expect(editor.geometryReady.value).toBe(false)
    editor.resetShape()
    expect(editor.shapeProblem.value).toBeUndefined()
    expect(editor.geometryReady.value).toBe(true)
  })

  it('draws a new area vertex by vertex and creates it with a closed ring', async () => {
    const { editor, submit } = await setup()
    editor.begin('create', 'areas', undefined, 'Polygon')
    editor.picking.value = true
    editor.addVertex([14.5, 50])
    editor.addVertex([14.51, 50])
    expect(editor.finishDrawing()).toBe('tooFew')
    expect(editor.picking.value).toBe(true)
    editor.addVertex([14.6, 50])
    editor.removeLastVertex()
    editor.addVertex([14.51, 50.01])
    expect(editor.finishDrawing()).toBeUndefined()
    expect(editor.canUndoStep.value).toBe(false)
    await editor.submit()
    const request = submit.mock.calls[0]![0]
    expect(request.operation).toBe('create')
    expect(request.after?.properties).toEqual({ category: 'area' })
    expect(request.after?.geometry).toEqual({
      type: 'Polygon', coordinates: [[[14.5, 50], [14.51, 50], [14.51, 50.01], [14.5, 50]]],
    })
  })

  it('edits only the details of a multi-part area and keeps its geometry', async () => {
    const { editor, submit } = await setup()
    editor.begin('update', 'areas', featureKey('islands'))
    expect(editor.draft.value?.shapeEditable).toBe(false)
    expect(editor.setVertices([[14, 50], [14.1, 50], [14.1, 50.1]])).toBe(false)
    expect(editor.rendered.value.get('shapes')!.features).toHaveLength(3)
    editor.draft.value!.binding!.setProperty('title', 'Islands')
    await editor.submit()
    expect(submit.mock.calls[0]![0].after?.geometry).toEqual(collection().features[2]!.geometry)
  })

  it('applies line changes to the collection and rejects broken geometry from the host', () => {
    const data = collection()
    const before = data.features[0]! as EditRequest['after'] & object
    const after = { ...before, geometry: { type: 'LineString' as const, coordinates: [[14, 50], [14.1, 50]] } }
    const request = {
      operation: 'update', before, after, layerId: 'routes', sourceId: 'shapes', requestId: 'r', metadata: {},
    } as EditRequest
    expect(applyFeatureChange(data, request, after).features[0]!.geometry).toEqual(after.geometry)
    const broken = { ...after, geometry: { type: 'LineString' as const, coordinates: [[14, 50]] } }
    expect(() => applyFeatureChange(data, request, broken)).toThrow('invalid geometry')
  })
})
