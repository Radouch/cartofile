import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import FeatureChooser from '@/runtime/components/FeatureChooser.vue'
import type { FeatureSelectionV1, ResolvedFeatureLayerV2 } from '@/runtime/types'

const layer: ResolvedFeatureLayerV2 = {
  id: 'sample',
  title: 'Sample features',
  localizedTitle: { en: 'Sample features' },
  source: { id: 'sample', type: 'geojson', data: './sample.geojson', attribution: 'Sample data' },
  styles: [
    { id: 'places', geometry: 'Point', style: { type: 'circle', color: '#663322', radius: 5 } },
    { id: 'routes', geometry: 'LineString', style: { type: 'line', color: '#216869', width: 3 } },
  ],
  popup: { id: 'sample', title: { field: 'properties.title', format: 'localized' }, labels: {}, nodes: [] },
  legend: [
    { id: 'place-entry', ruleId: 'places', label: 'Place', localizedLabel: { en: 'Place' } },
    { id: 'route-entry', ruleId: 'routes', label: 'Route', localizedLabel: { en: 'Route' } },
  ],
}

const point: FeatureSelectionV1 = {
  layerId: 'sample', featureId: 'museum', properties: { title: { en: 'The quiet museum' } },
  geometry: { type: 'Point', coordinates: [14.437, 50.091] }, anchor: [14.437, 50.091],
}
const route: FeatureSelectionV1 = {
  layerId: 'sample', featureId: 'river', properties: { title: { en: 'River route' } },
  geometry: { type: 'LineString', coordinates: [[14.43, 50.09], [14.44, 50.09]] }, anchor: [14.437, 50.091],
}

let app: App | undefined

afterEach(() => {
  app?.unmount()
  app = undefined
  document.body.replaceChildren()
})

async function mountChooser() {
  const onChoose = vi.fn()
  const onClose = vi.fn()
  const onHighlight = vi.fn()
  const root = document.createElement('div')
  document.body.append(root)
  app = createApp({
    render: () => h(FeatureChooser, {
      choices: [point, route], layers: [layer], position: { x: 100, y: 100 },
      onChoose, onClose, onHighlight,
    }),
  })
  app.mount(root)
  for (let index = 0; index < 3; index += 1) await nextTick()
  const items = () => [...root.querySelectorAll<HTMLButtonElement>('.map-feature-chooser__item')]
  return { root, items, onChoose, onClose, onHighlight }
}

describe('FeatureChooser', () => {
  it('lists each feature with its title and legend entry, and focuses the first', async () => {
    const { root, items, onHighlight } = await mountChooser()

    expect(root.querySelector('h2')?.textContent).toContain('Choose a feature (2)')
    const text = (selector: string) => items().map((item) => item.querySelector(selector)?.textContent?.trim())
    expect(text('.map-feature-chooser__name')).toEqual(['The quiet museum', 'River route'])
    expect(text('.map-feature-chooser__detail')).toEqual(['Place · Sample features', 'Route · Sample features'])
    expect(document.activeElement).toBe(items()[0])
    expect(onHighlight).toHaveBeenLastCalledWith(point.geometry)
  })

  it('moves with the arrow keys and makes the focused feature glow', async () => {
    const { root, items, onHighlight } = await mountChooser()

    root.querySelector('article')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()
    expect(document.activeElement).toBe(items()[1])
    expect(onHighlight).toHaveBeenLastCalledWith(route.geometry)

    root.querySelector('article')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()
    expect(document.activeElement).toBe(items()[0])
  })

  it('reports the chosen feature, and closes with Escape', async () => {
    const { root, items, onChoose, onClose } = await mountChooser()

    items()[1]!.click()
    expect(onChoose).toHaveBeenCalledWith(route)

    root.querySelector('article')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('stops the glow when it closes', async () => {
    const { onHighlight } = await mountChooser()
    app?.unmount()
    app = undefined
    expect(onHighlight).toHaveBeenLastCalledWith(undefined)
  })
})
