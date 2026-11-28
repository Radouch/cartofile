import { describe, expect, it, vi } from 'vitest'

import {
  EDIT_RENDER_KEY,
  featureKey,
  parseCoordinates,
  layerChoices,
  readFeatureCollection,
} from '@/runtime/editing/featureData'
import { loadFeatureEditor } from '@/runtime/editing/featureEditor'
import type { EditableCollection, EditRequest, EditResult, PointFeature } from '@/runtime/editing/types'
import type { ResolvedFeatureLayerV2 } from '@/runtime/types'

const layer: ResolvedFeatureLayerV2 = {
  id: 'sample-places',
  title: 'Places',
  localizedTitle: { en: 'Places' },
  source: { id: 'places', type: 'geojson', data: './places.geojson', attribution: 'Sample data' },
  styles: [{
    id: 'places', geometry: 'Point', match: { property: 'category', values: ['place'] },
    style: { type: 'circle', color: '#663322', radius: 5 },
  }],
  popup: { id: 'place', title: { field: 'properties.title', format: 'localized' }, labels: {}, nodes: [] },
  legend: [],
}

function makePoint(id: string | number, longitude = 14.4): PointFeature {
  return {
    type: 'Feature',
    id,
    bbox: [longitude, 50, longitude, 50],
    geometry: { type: 'Point', coordinates: [longitude, 50, 120] },
    properties: { title: { en: 'Site', cs: 'Místo' }, category: 'place', links: [{ label: 'source' }] },
  }
}

function makeCollection(): EditableCollection {
  return {
    type: 'FeatureCollection',
    bbox: [14.4, 50, 14.5, 50],
    features: [makePoint(1), makePoint('1', 14.5), { type: 'Feature', id: 'unlocated', geometry: null, properties: null }],
  }
}

async function setup(
  submit: (request: EditRequest) => Promise<EditResult>,
  data = makeCollection(),
  intent: 'local' | 'proposal' | 'direct' = 'local',
) {
  const signal = new AbortController()
  const emit = vi.fn()
  const editor = await loadFeatureEditor([layer], {
    intent,
    loadSourceData: async () => data,
    initialProperties: () => ({ category: 'place' }),
    submit,
  }, signal.signal, emit)
  return { editor, emit, signal }
}

describe('point editing', () => {
  it('looks up original features without confusing numeric and string IDs', async () => {
    const original = makeCollection()
    const { editor } = await setup(async () => ({ status: 'submitted' }), original)
    expect(editor.targets.value.map(({ feature }) => feature.id)).toEqual([1, '1'])
    const rendered = editor.rendered.value.get(layer.source.id)!
    expect(rendered.features.map((feature) => feature.properties?.[EDIT_RENDER_KEY]))
      .toEqual([featureKey(1), featureKey('1')])
    expect(original.features[0]?.properties).not.toHaveProperty(EDIT_RENDER_KEY)
    expect(original.features[2]?.geometry).toBeNull()
  })

  it('excludes ambiguous IDs from available edits and rejects collisions with the rendering field', async () => {
    const data = makeCollection()
    data.features.push(makePoint(1))
    const { editor } = await setup(async () => ({ status: 'submitted' }), data)
    expect(editor.targets.value.map(({ feature }) => feature.id)).toEqual(['1'])
    data.features[0]!.properties![EDIT_RENDER_KEY] = 'from imported data'
    expect(() => readFeatureCollection(data)).toThrow(/__emcKey/)
  })

  it('preserves original metadata and height while applying a point update by source identity', async () => {
    const submit = vi.fn(async (request: EditRequest): Promise<EditResult> =>
      ({ status: 'applied', scope: 'local', feature: request.after }),
    )
    const { editor, emit } = await setup(submit)
    editor.begin('update', layer.id, featureKey('1'))
    const form = editor.draft.value!.binding!
    form.setProperty('title', { ...form.getProperties().title as object, en: 'Updated' })
    form.setMetadata('note', 'Review the name')
    editor.longitude.value = '15'
    expect(editor.targets.value[1]?.feature.geometry.coordinates[0]).toBe(14.5)
    await editor.submit()
    const request = submit.mock.calls[0]![0]
    expect(request.before?.id).toBe('1')
    expect(request.after).toMatchObject({
      id: '1', geometry: { coordinates: [15, 50, 120] },
      properties: { title: { en: 'Updated', cs: 'Místo' }, links: [{ label: 'source' }] },
    })
    expect(request.after?.properties).not.toHaveProperty(EDIT_RENDER_KEY)
    expect(request.after?.properties).not.toHaveProperty('note')
    expect(request.after).not.toHaveProperty('bbox')
    expect(request.metadata).toEqual({ note: 'Review the name' })
    expect(editor.targets.value.map(({ feature }) => feature.geometry.coordinates[0])).toEqual([14.4, 15])
    expect(emit).toHaveBeenLastCalledWith({ type: 'finished', result: { status: 'applied', scope: 'local', feature: request.after } })
  })

  it('creates a point with a host-provided ID and removes it only after confirmation', async () => {
    const { editor } = await setup(async (request) => ({
      status: 'applied', scope: 'local',
      feature: request.operation === 'create' ? { ...request.after, id: 'new-place' } : null,
    }))
    editor.begin('create', layer.id)
    editor.picking.value = true
    expect(editor.choosePosition([374.6, 50])).toBe(true)
    await editor.submit()
    expect(editor.targets.value.at(-1)?.feature).toMatchObject({ id: 'new-place', geometry: { coordinates: [14.6, 50] } })
    editor.begin('delete', layer.id, featureKey('new-place'))
    expect(editor.targets.value).toHaveLength(3)
    await editor.submit()
    expect(editor.targets.value).toHaveLength(2)
  })

  it('offers a visibility warning only for layers using the same source and allows submission', async () => {
    const submit = vi.fn(async (): Promise<EditResult> => ({ status: 'submitted', reference: 'test-proposal' }))
    const { editor } = await setup(submit)
    editor.begin('update', layer.id, featureKey(1))
    editor.draft.value!.binding!.setProperty('category', 'archived')
    const otherLayer: ResolvedFeatureLayerV2 = {
      ...layer,
      source: { ...layer.source, id: 'different-source' },
      styles: [{ ...layer.styles[0]!, match: { property: 'category', values: ['archived'] } }],
    }
    expect(editor.willLeaveLayers([layer, otherLayer])).toBe(true)
    await editor.submit()
    expect(submit).toHaveBeenCalledOnce()
    expect(editor.result.value).toEqual({ status: 'submitted', reference: 'test-proposal' })
    expect(editor.targets.value[0]?.feature.properties?.category).toBe('place')
  })

  it('keeps the draft and request ID after a lost response and allows cancellation', async () => {
    const submit = vi.fn(async (_request: EditRequest): Promise<EditResult> => {
      throw new Error('No response')
    })
    const { editor, emit } = await setup(submit)
    editor.begin('update', layer.id, featureKey(1))
    editor.latitude.value = '50.1'
    await editor.submit()
    expect(editor.failure.value).toBe('No response')
    expect(editor.draft.value).toBeDefined()
    await editor.submit()
    expect(submit.mock.calls[0]?.[0]).toEqual(submit.mock.calls[1]?.[0])
    editor.cancel()
    expect(editor.draft.value).toBeUndefined()
    expect(editor.targets.value[0]?.feature.geometry.coordinates[1]).toBe(50)
    expect(emit).toHaveBeenLastCalledWith({ type: 'finished', result: { status: 'cancelled' } })
  })

  it('offers the values from the layer style rules with their legend labels and symbols', async () => {
    const iconLayer: ResolvedFeatureLayerV2 = {
      ...layer,
      styles: [
        { id: 'ship', geometry: 'Point', match: { property: 'category', values: ['ship'] },
          style: { type: 'icon', image: '/ship.svg', fallback: { type: 'circle', color: '#d24b32', radius: 9 } } },
        { id: 'other', geometry: 'Point', match: { property: 'category', values: ['other', 'misc'] },
          style: { type: 'circle', color: '#e09a2c', radius: 7 } },
        { id: 'route', geometry: 'LineString', match: { property: 'category', values: ['route'] },
          style: { type: 'line', color: '#000', width: 2 } },
      ],
      legend: [{ id: 'ship-entry', ruleId: 'ship', label: 'Ship marker', localizedLabel: { en: 'Ship marker' } }],
    }
    expect(layerChoices(iconLayer)).toEqual([
      { property: 'category', value: 'ship', label: 'Ship marker', image: '/ship.svg', color: '#d24b32' },
      { property: 'category', value: 'other', label: 'other', color: '#e09a2c' },
      { property: 'category', value: 'misc', label: 'misc', color: '#e09a2c' },
    ])

    const { editor } = await setup(async () => ({ status: 'submitted' }))
    editor.begin('update', layer.id, featureKey(1))
    expect(editor.draft.value!.binding!.getChoices()).toEqual([{ property: 'category', value: 'place', label: 'place', color: '#663322' }])
  })

  it('reads coordinates typed or pasted in common forms', () => {
    expect(parseCoordinates('50.0875, 14.4213')).toEqual([14.4213, 50.0875])
    expect(parseCoordinates('50.0875 14.4213')).toEqual([14.4213, 50.0875])
    expect(parseCoordinates('50.0875° N, 14.4213° E')).toEqual([14.4213, 50.0875])
    expect(parseCoordinates('E 14.4, N 50.1')).toEqual([14.4, 50.1])
    expect(parseCoordinates('33.9 S; 151.2 W')).toEqual([-151.2, -33.9])
    for (const text of ['', '50.1', '50.0814.42', '91, 10', '50.1, 14.4, 3', 'N 50, N 14']) {
      expect(parseCoordinates(text)).toBeUndefined()
    }
  })

  it('hides the point being changed from the rendered data and rounds map positions to about a meter', async () => {
    const { editor } = await setup(async () => ({ status: 'submitted' }))
    editor.begin('update', layer.id, featureKey('1'))
    const rendered = editor.rendered.value.get(layer.source.id)!
    expect(rendered.features.map((feature) => feature.id)).toEqual([1])
    expect(editor.setPosition([14.123456789, 50.987654321])).toBe(true)
    expect(editor.position.value).toEqual([14.12346, 50.98765])
    expect(editor.setPosition([14, 89])).toBe(false)
    editor.cancel()
    expect(editor.rendered.value.get(layer.source.id)!.features.map((feature) => feature.id)).toEqual([1, '1'])
  })

  it('undoes the last local change by sending the opposite request to the host', async () => {
    const submit = vi.fn(async (request: EditRequest): Promise<EditResult> => ({
      status: 'applied', scope: 'local',
      feature: request.operation === 'delete' ? null
        : request.operation === 'create' ? { ...request.after, id: request.after.id ?? 'new-place' } : request.after,
    }))
    const { editor } = await setup(submit)

    editor.begin('update', layer.id, featureKey(1))
    editor.longitude.value = '15'
    await editor.submit()
    expect(editor.changeCount.value).toBe(1)
    expect(editor.canUndo.value).toBe(true)
    await editor.undo()
    const undoUpdate = submit.mock.calls[1]![0]
    expect(undoUpdate).toMatchObject({ operation: 'update', metadata: { undoes: submit.mock.calls[0]![0].requestId } })
    expect(undoUpdate.after?.geometry.coordinates).toEqual([14.4, 50, 120])
    expect(editor.targets.value[0]?.feature.geometry.coordinates[0]).toBe(14.4)
    expect(editor.changeCount.value).toBe(0)
    expect(editor.notice.value?.status).toBe('undone')
    expect(editor.canUndo.value).toBe(false)

    editor.begin('delete', layer.id, featureKey('1'))
    await editor.submit()
    expect(editor.targets.value).toHaveLength(1)
    await editor.undo()
    expect(submit.mock.calls[3]![0]).toMatchObject({ operation: 'create', after: { id: '1' } })
    expect(editor.targets.value.map(({ feature }) => feature.id)).toEqual([1, '1'])

    editor.begin('create', layer.id)
    editor.setPosition([14.6, 50.1])
    await editor.submit()
    expect(editor.changeCount.value).toBe(1)
    await editor.undo()
    expect(submit.mock.calls[5]![0]).toMatchObject({ operation: 'delete', before: { id: 'new-place' } })
    expect(editor.targets.value).toHaveLength(2)

    editor.begin('update', layer.id, featureKey(1))
    await editor.submit()
    editor.markChangesSaved()
    expect(editor.changeCount.value).toBe(0)
  })

  it('counts each changed point once, however many times it was saved', async () => {
    const submit = vi.fn(async (request: EditRequest): Promise<EditResult> => ({
      status: 'applied', scope: 'local',
      feature: request.operation === 'delete' ? null
        : request.operation === 'create' ? { ...request.after, id: request.after.id ?? 'new-place' } : request.after,
    }))
    const { editor } = await setup(submit)

    editor.begin('create', layer.id)
    editor.setPosition([14.6, 50.1])
    await editor.submit()
    editor.begin('update', layer.id, featureKey(1))
    editor.setPosition([14.5, 50.05])
    await editor.submit()
    editor.begin('update', layer.id, featureKey(1))
    editor.draft.value!.binding!.setProperty('category', 'ship')
    await editor.submit()
    expect(submit).toHaveBeenCalledTimes(3)
    expect(editor.changeCount.value).toBe(2)

    // Undoing the second save of a point leaves it changed by the first one.
    await editor.undo()
    expect(editor.changeCount.value).toBe(2)

    editor.begin('update', layer.id, featureKey('1'))
    editor.setPosition([14.7, 50.2])
    await editor.submit()
    expect(editor.changeCount.value).toBe(3)
    await editor.undo()
    expect(editor.changeCount.value).toBe(2)

    editor.markChangesSaved()
    expect(editor.changeCount.value).toBe(0)
    editor.begin('update', layer.id, featureKey(1))
    await editor.submit()
    expect(editor.changeCount.value).toBe(1)
  })

  it('offers no undo for proposals or published changes', async () => {
    const proposal = await setup(async () => ({ status: 'submitted', reference: 'r-1' }), makeCollection(), 'proposal')
    proposal.editor.begin('update', layer.id, featureKey(1))
    await proposal.editor.submit()
    expect(proposal.editor.notice.value).toMatchObject({ status: 'submitted', reference: 'r-1', operation: 'update' })
    expect(proposal.editor.canUndo.value).toBe(false)
    expect(proposal.editor.changeCount.value).toBe(0)

    const published = await setup(async (request) => ({ status: 'applied', scope: 'published', feature: request.after }),
      makeCollection(), 'direct')
    published.editor.begin('update', layer.id, featureKey(1))
    await published.editor.submit()
    expect(published.editor.notice.value).toMatchObject({ status: 'applied', scope: 'published' })
    expect(published.editor.canUndo.value).toBe(false)
  })
})
