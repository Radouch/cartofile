import { createApp, h, nextTick, reactive } from 'vue'
import { describe, expect, it, vi } from 'vitest'

import MapLayerPanel from '@/runtime/components/MapLayerPanel.vue'
import type {
  MapStateStoreV2,
  ResolvedMapCompositionV2,
} from '@/runtime/configuration/resolveMapState'
import { createRuntimeLocalization } from '@/runtime/localization/locale'
import type { ResolvedFeatureLayerV2, ResolvedMapLayerV2 } from '@/runtime/types'

const base: ResolvedMapLayerV2 = {
  id: 'plain', role: 'base', type: 'raster-xyz', title: 'Plain map', tiles: [], attribution: '',
}
const overlay: ResolvedMapLayerV2 = { ...base, id: 'imagery', role: 'overlay', title: 'Imagery' }

const feature: ResolvedFeatureLayerV2 = {
  id: 'sample',
  title: 'Places',
  localizedTitle: { en: 'Places' },
  source: { id: 'sample', type: 'geojson', data: './sample.geojson', attribution: 'Sample data' },
  styles: [{ id: 'place', geometry: 'Point', style: { type: 'circle', color: '#663322', radius: 5 } }],
  popup: { id: 'sample', title: { field: 'properties.title', format: 'localized' }, labels: {}, nodes: [] },
  legend: [{ id: 'place-entry', ruleId: 'place', label: 'Place marker', localizedLabel: { en: 'Place marker' } }],
}

const hiddenFeature: ResolvedFeatureLayerV2 = { ...feature, id: 'hidden', title: 'Hidden features' }
const hiddenOverlay: ResolvedMapLayerV2 = { ...overlay, id: 'hidden-overlay', title: 'Hidden overlay' }
const layers = [base, overlay, hiddenOverlay]
const featureLayers = [feature, hiddenFeature]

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

  it('shows the current basemap and active layer counts in the summaries', () => {
    const { app, root } = mountPanel()
    const translate = createRuntimeLocalization('en').translate
    expect(root.querySelector('.map-control--basemaps summary')?.textContent).toContain('Plain map')
    expect(root.querySelector('.map-control--overlays summary')?.textContent).toContain(
      translate('layers.activeCount', { count: 1, total: 2 }),
    )
    expect(root.querySelector('.map-control--features summary')?.textContent).toContain(
      translate('layers.activeCount', { count: 1, total: 2 }),
    )
    app.unmount()
  })

  it('enables feature reorder controls only in reorder mode and shows a legend for visible layers', async () => {
    const { app, root, composition, moveFeature } = mountPanel()
    const section = root.querySelector<HTMLDetailsElement>('.map-control--features')!
    section.open = true
    const reorder = section.querySelector<HTMLButtonElement>('[data-map-feature-reorder]')!
    const legend = section.querySelector<HTMLButtonElement>('[data-map-feature-legend]')!
    expect(reorder.getAttribute('aria-pressed')).toBe('false')
    expect(section.querySelector('.map-control__layer-order')).toBeNull()

    reorder.click()
    await nextTick()
    expect(reorder.getAttribute('aria-pressed')).toBe('true')
    section.querySelector<HTMLButtonElement>('[data-map-feature-row="sample"] .map-control__layer-order button')!.click()
    expect(moveFeature).toHaveBeenCalledWith('sample', 'up')

    legend.click()
    await nextTick()
    expect(legend.getAttribute('aria-pressed')).toBe('true')
    expect(section.querySelectorAll('.map-control__legend')).toHaveLength(1)
    expect(section.textContent).toContain('Place marker')
    expect(section.textContent).not.toContain('Hidden features')
    expect(section.querySelector('input, .map-control__layer-order')).toBeNull()

    expect(section.contains(reorder)).toBe(true)
    expect(reorder.getAttribute('aria-pressed')).toBe('false')
    reorder.click()
    await nextTick()
    expect(legend.getAttribute('aria-pressed')).toBe('false')
    expect(reorder.getAttribute('aria-pressed')).toBe('true')
    expect(section.querySelector('.map-control__layer-order')).not.toBeNull()

    legend.click()
    await nextTick()
    composition.mapState.featureIds = []
    await nextTick()
    expect(section.querySelector('.map-control__legend')).toBeNull()
    expect(section.querySelector('.map-control__empty')).not.toBeNull()
    app.unmount()
  })

  it('draws a line sample as a bar without height, so the row centers it', async () => {
    const route: ResolvedFeatureLayerV2 = {
      ...feature,
      styles: [
        { id: 'place', geometry: 'LineString', style: { type: 'line', color: '#216869', width: 3, dashArray: [2, 1] } },
      ],
    }
    const { app, root } = mountPanel({ featureLayers: [route] })
    root.querySelector<HTMLButtonElement>('[data-map-feature-legend]')!.click()
    await nextTick()
    const sample = root.querySelector<HTMLElement>('.map-control__legend-swatch')!
    expect(sample.style.height).toBe('0px')
    expect(sample.style.borderTop).toContain('3px dashed')
    app.unmount()
  })

  it('hides reordering when disallowed and emits the optional reset action', () => {
    const { app, root, onResetMap } = mountPanel({ allowReorder: false, canReset: true })
    expect(root.querySelector('[data-map-feature-reorder]')).toBeNull()
    expect(root.querySelector('[data-map-overlay-reorder]')).toBeNull()
    root.querySelector<HTMLButtonElement>('.map-layer-reset')!.click()
    expect(onResetMap).toHaveBeenCalledOnce()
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

function mountPanel(options: { allowReorder?: boolean; canReset?: boolean; featureLayers?: ResolvedFeatureLayerV2[] } = {}) {
  const root = document.createElement('div')
  document.body.append(root)
  const composition = reactive({
    mapState: {
      baseId: base.id,
      overlayIds: [overlay.id],
      overlayOrder: [overlay.id, hiddenOverlay.id],
      overlayOpacityOverridesById: {},
      featureIds: [feature.id],
      featureOrder: featureLayers.map((layer) => layer.id),
    },
    base,
    overlays: [overlay],
    layers,
    features: [feature],
    effectiveOpacityByLayerId: {},
  }) satisfies ResolvedMapCompositionV2
  const moveFeature = vi.fn()
  const onResetMap = vi.fn()
  const app = createApp({
    render: () =>
      h(MapLayerPanel, {
        layers,
        featureLayers,
        composition,
        stateStore: { moveFeature } as unknown as MapStateStoreV2,
        onResetMap,
        disabled: false,
        ...options,
      }),
  })
  app.mount(root)
  return { app, root, composition, moveFeature, onResetMap }
}
