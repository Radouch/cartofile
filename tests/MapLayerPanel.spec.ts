import { createApp, h, nextTick, type App } from 'vue'
import { describe, expect, it } from 'vitest'

import MapLayerPanel from '@/runtime/components/MapLayerPanel.vue'
import type {
  MapStateStoreV2,
  ResolvedMapCompositionV2,
} from '@/runtime/configuration/resolveMapState'

describe('MapLayerPanel', () => {
  it('lets only one layer section be open at a time', () => {
    const { app, root } = mountPanel()
    const sections = [...root.querySelectorAll('details')]
    const names = new Set(sections.map((section) => section.getAttribute('name')))

    expect(sections).toHaveLength(3)
    expect(names.size).toBe(1)
    expect([...names][0]).toMatch(/^map-layer-sections-/)
    app.unmount()
  })

  it('opens the layer sheet from its button and closes it with Escape', async () => {
    const { app, root } = mountPanel()
    const toggle = root.querySelector<HTMLButtonElement>('.map-layer-toggle')!
    const panel = root.querySelector<HTMLElement>('.map-presentation__controls')!

    expect(toggle.getAttribute('aria-controls')).toBe(panel.id)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')

    toggle.click()
    await nextTick()
    await nextTick()
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(panel.classList.contains('is-sheet-open')).toBe(true)
    expect(document.activeElement).toBe(root.querySelector('.map-layer-sheet__close'))

    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    await nextTick()
    expect(panel.classList.contains('is-sheet-open')).toBe(false)
    expect(document.activeElement).toBe(toggle)
    app.unmount()
  })
})

function mountPanel(): { app: App; root: HTMLElement } {
  const root = document.createElement('div')
  document.body.append(root)
  const composition = {
    mapState: {
      baseId: undefined,
      overlayIds: [],
      overlayOrder: [],
      featureIds: [],
      featureOrder: [],
    },
    effectiveOpacityByLayerId: {},
  } as unknown as ResolvedMapCompositionV2
  const app = createApp({
    render: () =>
      h(MapLayerPanel, {
        layers: [],
        featureLayers: [],
        composition,
        stateStore: {} as MapStateStoreV2,
        disabled: false,
      }),
  })
  app.mount(root)
  return { app, root }
}
