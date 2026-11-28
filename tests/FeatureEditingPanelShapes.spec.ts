import { createApp, h, nextTick, reactive, ref, type App } from 'vue'
import { describe, expect, it, vi } from 'vitest'

import FeatureEditingPanel, { type EditingMapView } from '@/runtime/components/FeatureEditingPanel.vue'
import { featureKey } from '@/runtime/editing/featureData'
import { loadFeatureEditor } from '@/runtime/editing/featureEditor'
import type { EditRequest, EditResult } from '@/runtime/editing/types'
import type { FeatureSelectionV1, ResolvedFeatureLayerV2 } from '@/runtime/types'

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

async function mountPanel() {
  const submit = vi.fn(async (request: EditRequest): Promise<EditResult> => ({
    status: 'applied', scope: 'local',
    feature: request.operation === 'delete' ? null
      : request.operation === 'create' ? { ...request.after, id: 'new-area' } : request.after,
  }))
  const editor = await loadFeatureEditor([routes, areas], {
    intent: 'local',
    loadSourceData: async () => ({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature', id: 'river', properties: { title: { en: 'River walk' }, category: 'route' },
          geometry: { type: 'LineString', coordinates: [[14.39, 50.07], [14.415, 50.078], [14.428, 50.078]] },
        },
        {
          type: 'Feature', id: 'islands', properties: { title: { en: 'Islands' }, category: 'area' },
          geometry: {
            type: 'MultiPolygon',
            coordinates: [[[[14, 50], [14.1, 50], [14.1, 50.1], [14, 50]]], [[[15, 50], [15.1, 50], [15.1, 50.1], [15, 50]]]],
          },
        },
      ],
    }),
    initialProperties: ({ geometryType }) => ({ category: geometryType === 'Polygon' ? 'area' : 'route' }),
    submit,
  }, new AbortController().signal, () => {})
  // One thousandth of a degree is ten pixels on this pretend map.
  const view = {
    setEditVisuals: vi.fn(),
    setPlacing: vi.fn(),
    setPadding: vi.fn(),
    showPoint: vi.fn(),
    showBounds: vi.fn(),
    getCenter: vi.fn(() => undefined),
    project: vi.fn(([lng, lat]: [number, number]) => ({ x: lng * 10000, y: -lat * 10000 })),
    offsetPoint: vi.fn(([lng, lat]: [number, number], dx: number, dy: number) =>
      [lng + dx / 10000, lat - dy / 10000] as [number, number]),
  } satisfies EditingMapView
  const props = reactive<{ selection?: FeatureSelectionV1 }>({})
  const panel = ref<InstanceType<typeof FeatureEditingPanel>>()
  const root = document.createElement('div')
  document.body.append(root)
  const app: App = createApp({
    render: () => h(FeatureEditingPanel, {
      ref: panel, editor, visibleLayers: [routes, areas], selection: props.selection,
      narrow: false, view, cameraVersion: 0,
    }),
  })
  app.mount(root)
  const settle = async () => {
    for (let index = 0; index < 4; index += 1) await nextTick()
  }
  const select = async (layerId: string, id: string) => {
    props.selection = { layerId, featureId: featureKey(id)!, properties: {}, geometry: null, anchor: [14.41, 50.075] }
    await settle()
  }
  const button = (text: string) => [...root.querySelectorAll<HTMLButtonElement>('button')]
    .find((candidate) => candidate.textContent?.trim() === text || candidate.getAttribute('aria-label') === text)!
  const key = (name: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }))
  root.querySelector<HTMLButtonElement>('.map-editing__toggle')!.click()
  await settle()
  return { app, root, editor, view, panel, submit, settle, select, button, key }
}

describe('FeatureEditingPanel with lines and areas', () => {
  it('shows a selected route with its length and a glow, and offers to edit its geometry', async () => {
    const { app, root, view, select, button } = await mountPanel()
    await select('routes', 'river')
    expect(root.querySelector('.map-editing__card')?.textContent).toContain('Route · 2.9 km')
    expect(view.setEditVisuals).toHaveBeenLastCalledWith({
      selectedShape: expect.objectContaining({ tone: 'select', geometry: expect.objectContaining({ type: 'LineString' }) }),
    })
    expect(button('Edit geometry').disabled).toBe(false)
    expect(button('Move')).toBeUndefined()
    app.unmount()
  })

  it('selects an added vertex, nudges and deletes it, then saves and stays on the route', async () => {
    const { app, root, editor, view, panel, submit, settle, select, button, key } = await mountPanel()
    await select('routes', 'river')
    button('Edit geometry').click()
    await settle()
    expect(view.showBounds).toHaveBeenCalled()
    expect(view.setEditVisuals).toHaveBeenLastCalledWith(expect.objectContaining({
      shape: expect.objectContaining({ kind: 'LineString', vertices: [[14.39, 50.07], [14.415, 50.078], [14.428, 50.078]] }),
    }))
    // A click on a midpoint handle adds a vertex there.
    panel.value!.handleShapeChange([[14.39, 50.07], [14.4, 50.074], [14.415, 50.078], [14.428, 50.078]], true)
    await settle()
    expect(root.querySelector('.map-editing__vertex')?.textContent).toContain('Vertex 2 of 4')
    expect(root.querySelector('.map-editing__stats')?.textContent).toContain('originally 3')
    key('ArrowUp')
    await settle()
    expect(editor.vertices.value[1]).toEqual([14.4, 50.0741])
    key('Delete')
    await settle()
    expect(editor.vertices.value).toHaveLength(3)
    // A click next to a vertex selects it.
    expect(panel.value!.handleMapPoint([14.4281, 50.078])).toBe(true)
    await settle()
    expect(root.querySelector('.map-editing__vertex')?.textContent).toContain('Vertex 3 of 3')
    panel.value!.handleShapeChange([[14.39, 50.07], [14.415, 50.078], [14.43, 50.08]], true)
    await settle()
    button('Save').click()
    await settle()
    expect(submit.mock.calls[0]![0].after?.geometry).toEqual({
      type: 'LineString', coordinates: [[14.39, 50.07], [14.415, 50.078], [14.43, 50.08]],
    })
    expect(root.querySelector('.map-editing__card-status')?.textContent).toContain('Saved to the local copy')
    expect(root.querySelector('.map-editing__card .map-editing__title')?.textContent?.trim()).toBe('River walk')
    app.unmount()
  })

  it('draws a new area from the Add menu and closes it on the first vertex', async () => {
    const { app, root, editor, view, panel, submit, settle, button } = await mountPanel()
    button('Add').click()
    await settle()
    expect([...root.querySelectorAll('.map-editing__add-item')].map((item) => item.textContent?.trim()))
      .toEqual(['LineRoutes', 'AreaAreas'])
    root.querySelectorAll<HTMLButtonElement>('.map-editing__add-item')[1]!.click()
    await settle()
    expect(view.setPlacing).toHaveBeenLastCalledWith(true)
    expect(root.querySelector('.map-editing__bar')?.textContent).toContain('New area')
    for (const vertex of [[14.5, 50], [14.51, 50], [14.51, 50.01]] as const) panel.value!.handleMapPoint([...vertex])
    await settle()
    expect(view.setEditVisuals).toHaveBeenLastCalledWith({ drawing: expect.objectContaining({ kind: 'Polygon' }) })
    expect(editor.vertices.value).toHaveLength(3)
    panel.value!.handleMapPoint([14.5001, 50.0001])
    await settle()
    expect(editor.picking.value).toBe(false)
    expect(root.querySelector('.map-editing__eyebrow')?.textContent).toBe('New area')
    button('Save').click()
    await settle()
    expect(submit.mock.calls[0]![0].after?.geometry).toEqual({
      type: 'Polygon', coordinates: [[[14.5, 50], [14.51, 50], [14.51, 50.01], [14.5, 50]]],
    })
    app.unmount()
  })

  it('keeps the geometry of a multi-part area locked and says why', async () => {
    const { app, root, select, button } = await mountPanel()
    await select('areas', 'islands')
    expect(button('Edit geometry').disabled).toBe(true)
    expect(root.querySelector('.map-editing__card')?.textContent).toContain('several parts or holes')
    app.unmount()
  })
})
