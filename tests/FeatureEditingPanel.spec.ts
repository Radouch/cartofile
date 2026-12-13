import { createApp, h, nextTick, reactive, ref, type App } from 'vue'
import { describe, expect, it, vi } from 'vitest'

import FeatureEditingPanel, { type EditingMapView } from '@/runtime/components/FeatureEditingPanel.vue'
import { featureKey } from '@/runtime/editing/featureData'
import { loadFeatureEditor, type FeatureEditor } from '@/runtime/editing/featureEditor'
import type { EditRequest, EditResult } from '@/runtime/editing/types'
import type { FeatureSelectionV1, ResolvedFeatureLayerV2 } from '@/runtime/types'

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
  legend: [{ id: 'place-entry', ruleId: 'places', label: 'Place', localizedLabel: { en: 'Place' } }],
}

async function mountPanel(contextual: boolean | 'local' = false) {
  const proposal = contextual === true
  const submit = vi.fn(async (request: EditRequest): Promise<EditResult> => proposal ? ({
    status: 'submitted', reference: 'test-reference',
  }) : ({
    status: 'applied', scope: 'local',
    feature: request.operation === 'delete' ? null
      : request.operation === 'create' ? { ...request.after, id: request.after.id ?? 'new-place' } : request.after,
  }))
  const editor: FeatureEditor = await loadFeatureEditor([layer], {
    intent: proposal ? 'proposal' : 'local',
    contextual: !!contextual,
    loadSourceData: async () => ({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature', id: 'museum', geometry: { type: 'Point', coordinates: [14.437, 50.091] },
        properties: { title: { en: 'The quiet museum' }, category: 'place' },
      }],
    }),
    initialProperties: () => ({ category: 'place' }),
    submit,
  }, new AbortController().signal, () => {})
  const view = {
    setEditVisuals: vi.fn(),
    setPlacing: vi.fn(),
    setPadding: vi.fn(),
    showPoint: vi.fn(),
    showBounds: vi.fn(),
    getCenter: vi.fn(() => undefined),
    project: vi.fn(() => ({ x: 100, y: 100 })),
    offsetPoint: vi.fn(([lng, lat]: [number, number], dx: number, dy: number) =>
      [lng + dx / 1000, lat - dy / 1000] as [number, number]),
  } satisfies EditingMapView
  const props = reactive<{ selection?: FeatureSelectionV1 }>({})
  const panel = ref<InstanceType<typeof FeatureEditingPanel>>()
  const onVisibility = vi.fn()
  const onContextualEnd = vi.fn()
  const onClearSelection = vi.fn()
  const root = document.createElement('div')
  document.body.append(root)
  const app: App = createApp({
    render: () => h(FeatureEditingPanel, {
      ref: panel, editor, visibleLayers: [layer], selection: props.selection,
      narrow: false, view, cameraVersion: 0, contextual: editor.contextual, onVisibility, onContextualEnd, onClearSelection,
    }),
  })
  app.mount(root)
  const settle = async () => {
    for (let index = 0; index < 4; index += 1) await nextTick()
  }
  const select = async () => {
    props.selection = {
      layerId: layer.id, featureId: featureKey('museum')!, properties: {}, geometry: null, anchor: [14.437, 50.091],
    }
    await settle()
    return props.selection
  }
  const button = (text: string) => [...root.querySelectorAll<HTMLButtonElement>('button')]
    .find((candidate) => candidate.textContent?.trim() === text || candidate.getAttribute('aria-label') === text)!
  const tab = (name: string) => [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    .find((candidate) => candidate.textContent?.trim().startsWith(name))!
  const visiblePane = () => root.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden])')!
  return { app, root, editor, view, panel, submit, settle, select, button, tab, visiblePane, onVisibility, onContextualEnd, onClearSelection }
}

describe('FeatureEditingPanel', () => {
  it('opens a contextual edit directly and returns without changing the map on submit', async () => {
    const { app, root, panel, editor, settle, select, button, submit, onVisibility, onContextualEnd } = await mountPanel(true)
    const selection = await select()
    expect(root.querySelector('.map-editing__toggle')).toBeNull()
    expect(panel.value!.beginContextualUpdate({ ...selection, featureId: 'missing' })).toBeUndefined()
    expect(panel.value!.beginContextualUpdate({ ...selection, featureId: 'museum', linkId: 'museum' })).toBe(true)
    await settle()
    expect(root.querySelector('.map-editing__bar')).toBeNull()
    expect(button('Submit proposal')).toBeDefined()
    editor.setPosition([14.5, 50.1])
    await settle()
    button('Submit proposal').click()
    await settle()
    expect(submit).toHaveBeenCalledOnce()
    expect(onVisibility.mock.calls).toEqual([[true], [false]])
    expect(onContextualEnd).toHaveBeenCalledOnce()
    const toast = root.querySelector('.map-editing__toast')?.textContent
    expect(toast).toContain('Proposal for “The quiet museum” sent.')
    expect(toast).not.toContain('test-reference')
    expect(editor.targets.value[0]?.feature.geometry).toEqual({ type: 'Point', coordinates: [14.437, 50.091] })
    app.unmount()
  })

  it('allows cancelling contextual placement without submitting or entering browse mode', async () => {
    const { app, root, panel, editor, settle, button, submit, onVisibility } = await mountPanel(true)
    expect(panel.value!.beginContextualCreate(editor.additions[0]!)).toBe(true)
    await settle()
    expect(root.querySelector('.map-editing__bar')).not.toBeNull()
    button('Cancel').click()
    await settle()
    expect(onVisibility.mock.calls).toEqual([[true],[false]])
    expect(root.querySelector('.map-editing__bar')).toBeNull()
    expect(submit).not.toHaveBeenCalled()
    app.unmount()
  })

  it('keeps delete and undo in contextual local editing without a global switch', async () => {
    const { app, root, panel, editor, settle, select, button, submit, onClearSelection } = await mountPanel('local')
    expect(editor.contextual).toBe(true)
    const selection = await select()
    expect(root.querySelector('.map-editing__toggle')).toBeNull()
    expect(panel.value!.beginContextualUpdate(selection, 'delete')).toBe(true)
    await settle()
    expect(root.querySelector('.map-editing__card')?.textContent).toContain('The quiet museum')
    button('Delete').click()
    await settle()
    expect(submit).toHaveBeenLastCalledWith(expect.objectContaining({ operation: 'delete' }), expect.anything())
    expect(editor.targets.value).toHaveLength(0)
    expect(onClearSelection).toHaveBeenCalledOnce()
    button('Undo').click()
    await settle()
    expect(editor.targets.value[0]?.feature.id).toBe('museum')
    expect(root.querySelector('.map-editing__toggle')).toBeNull()
    app.unmount()
  })

  it('selects a clicked point, rings it on the map and offers its actions', async () => {
    const { app, root, view, settle, select, button } = await mountPanel()
    root.querySelector<HTMLButtonElement>('.map-editing__toggle')!.click()
    await settle()
    expect(root.querySelector('.map-editing__bar')?.textContent).toContain('Editing features')

    await select()
    expect(root.querySelector('.map-editing__card .map-editing__title')?.textContent?.trim()).toBe('The quiet museum')
    expect(root.querySelector('.map-editing__card')?.textContent).toContain('Place · 50.091, 14.437')
    expect(view.setEditVisuals).toHaveBeenLastCalledWith(expect.objectContaining({
      selected: expect.objectContaining({ coordinates: [14.437, 50.091], tone: 'select' }),
    }))
    expect(button('Edit details')).toBeDefined()
    expect(button('Move')).toBeDefined()
    expect(button('Delete')).toBeDefined()
    app.unmount()
  })

  it('names the point in the delete prompt and keeps it on request', async () => {
    const { app, root, view, settle, select, button, editor } = await mountPanel()
    root.querySelector<HTMLButtonElement>('.map-editing__toggle')!.click()
    await settle()
    await select()
    button('Delete').click()
    await settle()
    expect(root.querySelector('.map-editing__card .map-editing__title')?.textContent?.trim())
      .toBe('Delete “The quiet museum”?')
    expect(root.querySelector('.map-edit-button--danger')?.textContent?.trim()).toBe('Delete')
    expect(view.setEditVisuals).toHaveBeenLastCalledWith(expect.objectContaining({
      selected: expect.objectContaining({ tone: 'danger' }),
    }))
    button('Keep it').click()
    await settle()
    expect(editor.draft.value).toBeUndefined()
    expect(root.querySelector('.map-editing__card .map-editing__title')?.textContent?.trim()).toBe('The quiet museum')
    app.unmount()
  })

  it('edits the location in one field and refuses text that is not a coordinate pair', async () => {
    const { app, root, settle, select, button, editor, view, tab, visiblePane } = await mountPanel()
    root.querySelector<HTMLButtonElement>('.map-editing__toggle')!.click()
    await settle()
    await select()
    button('Edit details').click()
    await settle()
    expect(tab('Details').getAttribute('aria-selected')).toBe('true')
    tab('Location').click()
    await settle()
    const location = visiblePane().querySelector<HTMLInputElement>('input')!
    const save = root.querySelector<HTMLButtonElement>('.map-editing__footer .map-edit-button--primary')!
    expect(location.value).toBe('50.091, 14.437')

    location.value = '50.1'
    location.dispatchEvent(new Event('input'))
    await settle()
    expect(location.getAttribute('aria-invalid')).toBe('true')
    expect(save.disabled).toBe(true)

    location.value = '50.1, 14.5'
    location.dispatchEvent(new Event('input'))
    await settle()
    expect(editor.position.value).toEqual([14.5, 50.1])
    expect(save.disabled).toBe(false)
    expect(root.querySelector('.map-editing__hint')?.textContent).toMatch(/km from the old position/)
    expect(view.setEditVisuals).toHaveBeenLastCalledWith(expect.objectContaining({
      original: [14.437, 50.091], position: [14.5, 50.1], draggable: true,
    }))
    save.click()
    await settle()
    expect(root.querySelector('.map-editing__pill')?.textContent?.trim()).toBe('Unsaved features: 1')
    app.unmount()
  })

  it('stays on the point after saving so its details can be edited next', async () => {
    const { app, root, settle, select, button, editor, tab } = await mountPanel()
    root.querySelector<HTMLButtonElement>('.map-editing__toggle')!.click()
    await settle()
    await select()
    button('Move').click()
    await settle()
    editor.setPosition([14.5, 50.1])
    await settle()
    root.querySelector<HTMLButtonElement>('.map-editing__footer .map-edit-button--primary')!.click()
    await settle()

    expect(editor.draft.value).toBeUndefined()
    expect(root.querySelector('.map-editing__card .map-editing__title')?.textContent?.trim()).toBe('The quiet museum')
    expect(root.querySelector('.map-editing__card')?.textContent).toContain('50.1, 14.5')
    expect(root.querySelector('.map-editing__card-status')?.textContent).toContain('Saved to the local copy')
    expect(root.querySelector('.map-editing__toast')).toBeNull()

    button('Edit details').click()
    await settle()
    expect(editor.draft.value?.before?.geometry.coordinates).toEqual([14.5, 50.1])
    expect(tab('Details').getAttribute('aria-selected')).toBe('true')

    button('Cancel').click()
    await settle()
    expect(root.querySelector('.map-editing__card-status')?.textContent).toContain('Saved to the local copy')
    expect(root.querySelector('.map-editing__card-undo')).not.toBeNull()
    app.unmount()
  })

  it('undoes the saved change from the card and keeps the point selected', async () => {
    const { app, root, settle, select, button, editor } = await mountPanel()
    root.querySelector<HTMLButtonElement>('.map-editing__toggle')!.click()
    await settle()
    await select()
    button('Move').click()
    await settle()
    editor.setPosition([14.5, 50.1])
    await settle()
    root.querySelector<HTMLButtonElement>('.map-editing__footer .map-edit-button--primary')!.click()
    await settle()
    root.querySelector<HTMLButtonElement>('.map-editing__card-undo')!.click()
    await settle()
    await settle()
    expect(root.querySelector('.map-editing__card-status')?.textContent).toContain('Change undone')
    expect(root.querySelector('.map-editing__card')?.textContent).toContain('50.091, 14.437')
    expect(root.querySelector('.map-editing__card-undo')).toBeNull()
    app.unmount()
  })

  it('adds a point where the map is clicked, then shows the form', async () => {
    const { app, root, settle, button, panel, view, editor } = await mountPanel()
    root.querySelector<HTMLButtonElement>('.map-editing__toggle')!.click()
    await settle()
    button('Add point').click()
    await settle()
    expect(view.setPlacing).toHaveBeenLastCalledWith(true)
    expect(root.querySelector('.map-editing__bar')?.textContent).toContain('Click the map where the new point belongs')
    expect(root.querySelector<HTMLElement>('.map-editing__panel')?.hidden).toBe(true)

    expect(panel.value!.handleMapPoint([14.123456, 50.5])).toBe(true)
    await settle()
    expect(editor.position.value).toEqual([14.12346, 50.5])
    expect(view.setPlacing).toHaveBeenLastCalledWith(false)
    expect(root.querySelector<HTMLElement>('.map-editing__panel')?.hidden).toBe(false)
    expect(root.querySelector('.map-editing__eyebrow')?.textContent?.trim()).toBe('New point')
    app.unmount()
  })

  it('opens Move and Edit details as two tabs of the same edit and keeps changes when switching', async () => {
    const { app, root, settle, select, button, editor, panel, tab, visiblePane } = await mountPanel()
    root.querySelector<HTMLButtonElement>('.map-editing__toggle')!.click()
    await settle()
    await select()
    button('Move').click()
    await settle()
    expect(root.querySelector('.map-editing__panel')?.hasAttribute('hidden')).toBe(false)
    expect(tab('Location').getAttribute('aria-selected')).toBe('true')
    expect(visiblePane().textContent).toContain('Drag the point')

    expect(panel.value!.handleMapPoint([14.5, 50.1])).toBe(true)
    await settle()
    expect(editor.position.value).toEqual([14.5, 50.1])
    expect(tab('Location').querySelector('.map-editing__changed')).not.toBeNull()

    tab('Details').click()
    await settle()
    expect(visiblePane().id).toContain('pane-details')
    expect(editor.position.value).toEqual([14.5, 50.1])
    expect(panel.value!.handleMapPoint([15, 51])).toBe(true)
    expect(editor.position.value).toEqual([14.5, 50.1])

    editor.setPosition([14.6, 50.2])
    await settle()
    expect(tab('Location').getAttribute('aria-selected')).toBe('true')
    button('Back to the original position').click()
    await settle()
    expect(editor.position.value).toEqual([14.437, 50.091])
    expect(tab('Location').querySelector('.map-editing__changed')).toBeNull()

    expect(tab('Details').querySelector('.map-editing__changed')).toBeNull()
    editor.draft.value!.binding!.setProperty('category', 'other')
    await settle()
    expect(tab('Details').querySelector('.map-editing__changed')).not.toBeNull()
    expect(editor.detailsChanged.value).toBe(true)
    app.unmount()
  })

  it('moves the point with the arrow keys on the Location tab but not while typing', async () => {
    const { app, root, settle, select, button, editor, tab, visiblePane } = await mountPanel()
    root.querySelector<HTMLButtonElement>('.map-editing__toggle')!.click()
    await settle()
    await select()
    button('Move').click()
    await settle()
    const press = (key: string, target: EventTarget = document.body, shiftKey = false) => {
      const event = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true })
      target.dispatchEvent(event)
      return event
    }
    expect(press('ArrowRight').defaultPrevented).toBe(true)
    await settle()
    expect(editor.position.value).toEqual([14.438, 50.091])
    press('ArrowUp', document.body, true)
    await settle()
    expect(editor.position.value).toEqual([14.438, 50.101])

    press('ArrowLeft', visiblePane().querySelector('input')!)
    expect(editor.position.value).toEqual([14.438, 50.101])
    tab('Details').click()
    await settle()
    press('ArrowLeft')
    expect(editor.position.value).toEqual([14.438, 50.101])

    // Clicking the Location tab with the mouse puts the keys on the location, so every arrow moves the point.
    tab('Location').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    await settle()
    expect(document.activeElement).toBe(visiblePane())
    press('ArrowLeft', document.activeElement!)
    await settle()
    expect(editor.position.value).toEqual([14.437, 50.101])

    // On the tab itself, up and down move the point and left and right switch tabs.
    tab('Location').focus()
    press('ArrowDown', tab('Location'))
    await settle()
    expect(editor.position.value).toEqual([14.437, 50.1])
    press('ArrowLeft', tab('Location'))
    await settle()
    expect(tab('Details').getAttribute('aria-selected')).toBe('true')
    expect(editor.position.value).toEqual([14.437, 50.1])
    app.unmount()
  })

  it('closes an unchanged edit with Escape but keeps one with changes', async () => {
    const { app, root, settle, select, button, editor } = await mountPanel()
    root.querySelector<HTMLButtonElement>('.map-editing__toggle')!.click()
    await settle()
    await select()
    button('Move').click()
    await settle()
    editor.setPosition([14.5, 50.1])
    await settle()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await settle()
    expect(editor.draft.value).toBeDefined()
    editor.setPosition([14.437, 50.091])
    await settle()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await settle()
    expect(editor.draft.value).toBeUndefined()
    app.unmount()
  })
})
