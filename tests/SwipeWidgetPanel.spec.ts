import { describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

import SwipeWidgetPanel from '@/runtime/components/SwipeWidgetPanel.vue'
import { createMapState } from '@/runtime/configuration/resolveMapState'
import { resolveLocalizedLayers } from '@/runtime/localization/configuration'
import type {
  FeatureDefinitionV2,
  MapDefinitionV2,
  PresentationProfileV3,
  ResolvedFeatureDefinitionV2,
} from '@/runtime/types'

const mapDefinition: MapDefinitionV2 = {
  schemaVersion: 2,
  id: 'map',
  defaultBase: 'osm',
  layers: [
    {
      id: 'osm',
      title: 'OpenStreetMap',
      role: 'base',
      type: 'raster-xyz',
      tiles: ['https://example.test/{z}/{x}/{y}.png'],
      attribution: 'OSM',
    },
    {
      id: 'satellite',
      title: 'Satellite',
      role: 'base',
      type: 'raster-xyz',
      tiles: ['https://example.test/{z}/{x}/{y}.png'],
      attribution: 'Sat',
    },
    {
      id: 'hillshade',
      title: 'Hillshade',
      role: 'overlay',
      type: 'hillshade',
      encoding: 'terrarium',
      tiles: ['https://example.test/{z}/{x}/{y}.png'],
      attribution: 'DEM',
    },
  ],
}

const featureDefinition: ResolvedFeatureDefinitionV2 = {
  definition: {} as FeatureDefinitionV2,
  layers: [
    {
      id: 'places',
      title: 'Places',
      localizedTitle: { en: 'Places' },
      source: { id: 'src', type: 'geojson', data: 'https://example.test/a.geojson', attribution: 'Src' },
      styles: [{ id: 'p', geometry: 'Point', style: { type: 'circle', color: '#000', radius: 4 } }],
      legend: [],
      popup: { id: 'p', title: { field: 'properties.name', format: 'text' }, labels: {}, nodes: [] },
    },
  ],
}

const profile: PresentationProfileV3 = {
  schemaVersion: 3,
  id: 'swipe-test',
  interactionMode: 'direct',
  projectionSwitcher: true,
  initialView: { center: [0, 0], zoom: 2, projection: 'mercator' },
  initialMapState: { base: 'osm', overlays: [] },
  initialFeatureState: { visible: ['places'] },
  widgets: {
    swipe: {
      enabled: true,
      initiallyActive: true,
      left: { label: 'Main' },
      right: { label: 'Compare', base: 'satellite', overlays: [], featureLayers: [] },
    },
  },
}

describe('SwipeWidgetPanel', () => {
  it('edits right and left basemaps, overlays, and feature layers independently and emits collapse/turn-off', async () => {
    const store = createMapState(mapDefinition, profile, '/profile.json', 'en', featureDefinition)
    const composition = ref(store.getComposition())
    store.subscribe(() => {
      composition.value = store.getComposition()
    })

    const onCollapse = vi.fn()
    const onTurnOff = vi.fn()
    const host = document.createElement('div')
    document.body.appendChild(host)

    const app = createApp({
      render: () =>
        h(SwipeWidgetPanel, {
          id: 'swipe-panel',
          layers: resolveLocalizedLayers(mapDefinition.layers, 'en'),
          featureLayers: featureDefinition.layers,
          composition: composition.value,
          stateStore: store,
          onCollapse,
          onTurnOff,
        }),
    })
    app.mount(host)

    // Defaults to Right tab
    const rightTab = host.querySelector<HTMLButtonElement>('[data-map-swipe-tab="right"]')
    const leftTab = host.querySelector<HTMLButtonElement>('[data-map-swipe-tab="left"]')
    expect(leftTab?.textContent?.trim()).toBe('Left')
    expect(rightTab?.textContent?.trim()).toBe('Right')
    expect(rightTab?.getAttribute('aria-selected')).toBe('true')

    // Change right basemap, overlay, and feature layer without affecting left/main
    host.querySelector<HTMLButtonElement>('[data-map-swipe-base-id="osm"]')?.click()
    const rightHillshade = host.querySelector<HTMLInputElement>('[data-map-swipe-overlay-id="hillshade"]')!
    rightHillshade.checked = true
    rightHillshade.dispatchEvent(new Event('change', { bubbles: true }))
    const rightPlaces = host.querySelector<HTMLInputElement>('[data-map-swipe-feature-id="places"]')!
    rightPlaces.checked = true
    rightPlaces.dispatchEvent(new Event('change', { bubbles: true }))
    await nextTick()

    expect(store.getState().swipe?.rightBaseId).toBe('osm')
    expect(store.getState().swipe?.rightOverlayIds).toEqual(['hillshade'])
    expect(store.getState().swipe?.rightFeatureIds).toEqual(['places'])
    expect(store.getState().overlayIds).toEqual([])

    // Switch to Left tab and edit main map state
    leftTab?.click()
    await nextTick()
    expect(leftTab?.getAttribute('aria-selected')).toBe('true')
    host.querySelector<HTMLButtonElement>('[data-map-swipe-base-id="satellite"]')?.click()
    await nextTick()
    expect(store.getState().baseId).toBe('satellite')
    expect(store.getState().swipe?.rightBaseId).toBe('osm')

    // Escape collapses panel
    host.querySelector('.map-swipe-panel')?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
    expect(onCollapse).toHaveBeenCalledOnce()

    // Turn off emits turn-off
    host.querySelector<HTMLButtonElement>('[data-map-swipe-turn-off]')?.click()
    expect(onTurnOff).toHaveBeenCalledOnce()

    app.unmount()
    host.remove()
  })
})

it('offers only the configured layers and reports incorrect IDs', () => {
  const store = createMapState(mapDefinition, profile, '/profile.json', 'en', featureDefinition)
  const host = document.createElement('div')
  const app = createApp(SwipeWidgetPanel, {
    id: 'choices', layers: resolveLocalizedLayers(mapDefinition.layers, 'en'), featureLayers: featureDefinition.layers,
    stateStore: store, composition: store.getComposition(),
    choices: { basemaps: ['osm'], overlays: [], featureLayers: [] },
  })
  app.mount(host)
  try {
    expect(host.querySelectorAll('.map-swipe-panel__section')).toHaveLength(1)
    expect(host.querySelectorAll('[data-map-swipe-base-id]')).toHaveLength(1)
    expect(host.querySelector('[data-map-swipe-base-id="osm"]')).toBeTruthy()
    expect([...host.querySelectorAll('dd')].map(row => row.textContent)).toEqual(['OpenStreetMap, Places', 'Satellite'])
    expect(store.getState().swipe?.rightBaseId).toBe('satellite')
  } finally {
    app.unmount()
  }
  expect(() => createMapState(mapDefinition, {
    ...profile, widgets: { swipe: { enabled: true, selectableLayers: { overlays: ['osm'] } } },
  }, '/profile.json', 'en', featureDefinition)).toThrow('/widgets/swipe/selectableLayers/overlays/0')
})
