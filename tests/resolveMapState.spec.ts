import { describe, expect, it, vi } from 'vitest'

import {
  createMapState,
  resolveMapComposition,
  resolveMapState,
} from '@/runtime/configuration/resolveMapState'
import type {
  FeatureDefinitionV2,
  MapDefinitionV2,
  MapLayerV2,
  PresentationProfileV3,
  ResolvedFeatureDefinitionV2,
} from '@/runtime/types'

const definition: MapDefinitionV2 = {
  schemaVersion: 2,
  id: 'map',
  defaultBase: 'base-default',
  layers: [
    {
      id: 'base-default',
      title: 'Default base',
      role: 'base',
      type: 'raster-xyz',
      tiles: ['https://example.test/shared/{z}/{x}/{y}.png'],
      attribution: 'Example',
    },
    {
      id: 'overlay-top',
      title: 'Top overlay',
      role: 'overlay',
      type: 'raster-xyz',
      tiles: ['https://example.test/shared/{z}/{x}/{y}.png'],
      attribution: 'Example',
    },
    {
      id: 'base-alternate',
      title: 'Alternate base',
      role: 'base',
      type: 'hillshade',
      tiles: ['https://example.test/shared/{z}/{x}/{y}.png'],
      attribution: 'Example',
      encoding: 'terrarium',
    },
    {
      id: 'overlay-bottom',
      title: 'Bottom overlay',
      role: 'overlay',
      type: 'hillshade',
      tiles: ['https://example.test/shared/{z}/{x}/{y}.png'],
      attribution: 'Example',
      encoding: 'terrarium',
    },
  ],
}

const profile: PresentationProfileV3 = {
  schemaVersion: 3,
  id: 'profile',
  interactionMode: 'direct',
  projectionSwitcher: true,
  initialView: { center: [0, 0], zoom: 1, projection: 'mercator' },
  initialMapState: { overlays: ['overlay-bottom', 'overlay-top'] },
  widgets: {
    swipe: {
      enabled: true,
      initiallyActive: true,
      initialPosition: 45,
      allowLayerSelection: true,
      left: { label: 'Left' },
      right: { label: 'Right', base: 'base-alternate', overlays: ['overlay-top'] },
    },
  },
}

const emptyPopup = {
  id: 'details',
  title: { field: 'properties.title', format: 'text' as const },
  labels: {},
  nodes: [],
}

const featureDefinition: ResolvedFeatureDefinitionV2 = {
  definition: {} as FeatureDefinitionV2,
  layers: [
    {
      id: 'places',
      title: 'Places',
      localizedTitle: { en: 'Places' },
      source: {
        id: 'sample',
        type: 'geojson',
        data: 'https://example.test/sample.geojson',
        attribution: 'Example',
      },
      styles: [
        { id: 'place', geometry: 'Point', style: { type: 'circle', color: '#d24b32', radius: 8 } },
      ],
      legend: [],
      popup: emptyPopup,
    },
    {
      id: 'routes',
      title: 'Routes',
      localizedTitle: { en: 'Routes' },
      source: {
        id: 'sample',
        type: 'geojson',
        data: 'https://example.test/sample.geojson',
        attribution: 'Example',
      },
      styles: [{ id: 'route', geometry: 'LineString', style: { type: 'line', color: '#216869', width: 2 } }],
      legend: [],
      popup: emptyPopup,
    },
  ],
}

describe('v3 map state and composition resolution', () => {
  it('uses the profile base before the map default and preserves definition overlay order', () => {
    const state = resolveMapState(
      definition,
      {
        ...profile,
        widgets: undefined,
        initialMapState: { base: 'base-alternate', overlays: ['overlay-bottom', 'overlay-top'] },
      },
      '/profile.json',
    )

    expect(state).toEqual({
      baseId: 'base-alternate',
      overlayIds: ['overlay-top', 'overlay-bottom'],
      overlayOrder: ['overlay-top', 'overlay-bottom'],
      overlayOpacityOverridesById: {},
      featureIds: [],
      featureOrder: [],
    })
  })

  it('resolves swipe widget with independent right basemap and overlays while left mirrors main map state', () => {
    const composition = resolveMapComposition(definition, profile, '/profile.json')

    expect(composition.base.id).toBe('base-default')
    expect(composition.layers.map((layer) => layer.id)).toEqual([
      'base-default',
      'overlay-top',
      'overlay-bottom',
    ])
    expect(composition.swipe?.enabled).toBe(true)
    expect(composition.swipe?.active).toBe(true)
    expect(composition.swipe?.position).toBe(45)
    expect(composition.swipe?.allowLayerSelection).toBe(true)
    expect(composition.swipe?.left.layers.map((layer) => layer.id)).toEqual([
      'base-default',
      'overlay-top',
      'overlay-bottom',
    ])
    expect(composition.swipe?.right.layers.map((layer) => layer.id)).toEqual([
      'base-alternate',
      'overlay-top',
    ])
    expect(composition.swipe?.left.base.id).toBe('base-default')
    expect(composition.swipe?.right.base.id).toBe('base-alternate')
    expect(composition.swipe?.left.label).toBe('Left')
    expect(composition.swipe?.right.label).toBe('Right')
  })

  it('defaults omitted swipe right base to initial base and overlays/features to empty', () => {
    const minimalSwipe: PresentationProfileV3 = {
      ...profile,
      widgets: { swipe: { enabled: true } },
    }
    const composition = resolveMapComposition(definition, minimalSwipe, '/profile.json')

    expect(composition.swipe?.active).toBe(false)
    expect(composition.swipe?.position).toBe(50)
    expect(composition.swipe?.allowLayerSelection).toBe(true)
    expect(composition.swipe?.left.label).toBeUndefined()
    expect(composition.swipe?.right.label).toBeUndefined()
    expect(composition.swipe?.right.base.id).toBe('base-default')
    expect(composition.swipe?.right.overlays).toEqual([])
    expect(composition.swipe?.right.features).toEqual([])
  })

  it('keeps right swipe overlays and feature layers independent from main map visibility without double-checking', () => {
    const featureProfile: PresentationProfileV3 = {
      ...profile,
      initialMapState: { overlays: [] },
      initialFeatureState: { visible: ['places'] },
      widgets: {
        swipe: {
          enabled: true,
          initiallyActive: true,
          left: { label: 'Places' },
          right: {
            label: 'Routes',
            base: 'base-alternate',
            overlays: ['overlay-bottom'],
            featureLayers: ['routes'],
          },
        },
      },
    }

    const store = createMapState(definition, featureProfile, '/profile.json', 'en', featureDefinition)
    const initial = store.getComposition()

    expect(initial.overlays).toEqual([])
    expect(initial.features.map((layer) => layer.id)).toEqual(['places'])
    expect(initial.swipe?.left.overlays).toEqual([])
    expect(initial.swipe?.left.features.map((layer) => layer.id)).toEqual(['places'])
    expect(initial.swipe?.right.overlays.map((layer) => layer.id)).toEqual(['overlay-bottom'])
    expect(initial.swipe?.right.features.map((layer) => layer.id)).toEqual(['routes'])

    // Toggling main/left feature visibility leaves right pane untouched
    store.setFeatureVisible('places', false)
    expect(store.getComposition().swipe?.left.features).toEqual([])
    expect(store.getComposition().swipe?.right.features.map((layer) => layer.id)).toEqual(['routes'])

    // Toggling right pane layers works directly without touching left/main state
    store.setSwipeRightBase('base-default')
    store.setSwipeRightOverlayVisible('overlay-top', true)
    store.setSwipeRightFeatureVisible('places', true)
    store.setSwipeRightFeatureVisible('routes', false)

    const updated = store.getComposition()
    expect(updated.base.id).toBe('base-default')
    expect(updated.overlays).toEqual([])
    expect(updated.swipe?.right.base.id).toBe('base-default')
    expect(updated.swipe?.right.overlays.map((layer) => layer.id)).toEqual([
      'overlay-top',
      'overlay-bottom',
    ])
    expect(updated.swipe?.right.features.map((layer) => layer.id)).toEqual(['places'])
  })

  it('allows enabling editing alongside the swipe widget', () => {
    const editingSwipeProfile: PresentationProfileV3 = {
      ...profile,
      initialFeatureState: { visible: ['places'] },
      editing: { enabled: true, featureLayers: ['places'] },
    }

    expect(() =>
      resolveMapComposition(definition, editingSwipeProfile, '/profile.json', 'en', featureDefinition),
    ).not.toThrow()
  })

  it('reports contextual errors for missing or role-incompatible base and swipe choices', () => {
    expect(() =>
      resolveMapState(
        definition,
        { ...profile, initialMapState: { base: 'missing', overlays: [] } },
        '/profiles/embedded.json',
      ),
    ).toThrow('/initialMapState/base')

    expect(() =>
      resolveMapState(
        definition,
        { ...profile, initialMapState: { base: 'overlay-top', overlays: [] } },
        '/profiles/embedded.json',
      ),
    ).toThrow('must reference a base layer')

    expect(() =>
      resolveMapState(
        { ...definition, defaultBase: undefined },
        { ...profile, initialMapState: { overlays: [] } },
        '/profiles/embedded.json',
      ),
    ).toThrow('/initialMapState/base')

    expect(() =>
      resolveMapState(
        definition,
        {
          ...profile,
          widgets: { swipe: { enabled: true, right: { base: 'overlay-top' } } },
        },
        '/profiles/embedded.json',
      ),
    ).toThrow('/widgets/swipe/right/base')

    expect(() =>
      resolveMapState(
        definition,
        {
          ...profile,
          widgets: { swipe: { enabled: true, right: { overlays: ['base-default'] } } },
        },
        '/profiles/embedded.json',
      ),
    ).toThrow('/widgets/swipe/right/overlays/0')

    expect(() =>
      resolveMapState(
        definition,
        {
          ...profile,
          widgets: { swipe: { enabled: true, right: { featureLayers: ['places'] } } },
        },
        '/profiles/embedded.json',
      ),
    ).toThrow('/widgets/swipe/right/featureLayers')
  })

  it('exposes a subscribable state store for base replacement, overlay toggles, and swipe state', () => {
    const store = createMapState(definition, profile, '/profile.json')
    const listener = vi.fn()
    const unsubscribe = store.subscribe(listener)

    store.setBase('base-alternate')
    store.setOverlayVisible('overlay-top', false)
    store.setSwipeActive(false)
    store.setSwipePosition(70)

    expect(store.getState()).toEqual({
      baseId: 'base-alternate',
      overlayIds: ['overlay-bottom'],
      overlayOrder: ['overlay-top', 'overlay-bottom'],
      overlayOpacityOverridesById: {},
      featureIds: [],
      featureOrder: [],
      swipe: {
        active: false,
        position: 70,
        rightBaseId: 'base-alternate',
        rightOverlayIds: ['overlay-top'],
        rightFeatureIds: [],
      },
    })
    expect(store.getComposition().layers.map((layer) => layer.id)).toEqual([
      'base-alternate',
      'overlay-bottom',
    ])
    expect(listener).toHaveBeenCalledTimes(4)

    unsubscribe()
    store.setOverlayVisible('overlay-top', true)
    expect(listener).toHaveBeenCalledTimes(4)
  })

  it('preserves custom order across both panes when moving overlays and features', () => {
    const store = createMapState(
      definition,
      {
        ...profile,
        initialFeatureState: { visible: ['places', 'routes'] },
        widgets: {
          swipe: {
            enabled: true,
            initiallyActive: true,
            right: {
              overlays: ['overlay-top', 'overlay-bottom'],
              featureLayers: ['places', 'routes'],
            },
          },
        },
      },
      '/profile.json',
      'en',
      featureDefinition,
    )

    store.moveOverlay('overlay-top', 'up')
    store.moveFeature('places', 'up')

    const composition = store.getComposition()
    expect(composition.layers.map((layer) => layer.id)).toEqual([
      'base-default',
      'overlay-bottom',
      'overlay-top',
    ])
    expect(composition.swipe?.right.overlays.map((layer) => layer.id)).toEqual([
      'overlay-bottom',
      'overlay-top',
    ])
    expect(composition.features.map((layer) => layer.id)).toEqual(['routes', 'places'])
    expect(composition.swipe?.right.features.map((layer) => layer.id)).toEqual(['routes', 'places'])
  })

  it('tracks raster opacity overrides across both panes and leaves configured defaults intact', () => {
    const opacityDefinition: MapDefinitionV2 = {
      ...definition,
      layers: definition.layers.map((layer) =>
        layer.id === 'overlay-top'
          ? ({ ...layer, rendering: { opacity: 0.4 } } as MapLayerV2)
          : layer,
      ),
    }
    const store = createMapState(opacityDefinition, profile, '/profile.json')

    expect(store.getComposition().effectiveOpacityByLayerId['overlay-top']).toBe(0.4)
    expect(store.getComposition().swipe?.right.effectiveOpacityByLayerId['overlay-top']).toBe(0.4)
    store.setOverlayOpacity('overlay-top', 0.65)
    expect(store.getState().overlayOpacityOverridesById).toEqual({ 'overlay-top': 0.65 })
    expect(store.getComposition().effectiveOpacityByLayerId['overlay-top']).toBe(0.65)
    expect(store.getComposition().swipe?.right.effectiveOpacityByLayerId['overlay-top']).toBe(0.65)

    store.resetOverlayOpacity('overlay-top')
    expect(store.getState().overlayOpacityOverridesById).toEqual({})
    expect(store.getComposition().effectiveOpacityByLayerId['overlay-top']).toBe(0.4)
  })

  it('rejects opacity changes for hillshade, invalid opacity values, and invalid swipe position', () => {
    const store = createMapState(definition, profile, '/profile.json')

    expect(() => store.setOverlayOpacity('overlay-bottom', 0.5)).toThrow(
      'does not support opacity',
    )
    expect(() => store.setOverlayOpacity('overlay-top', 1.1)).toThrow(
      'between 0 and 1',
    )
    expect(() => store.setSwipePosition(101)).toThrow('between 0 and 100')
  })
})
