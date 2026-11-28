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
  PresentationProfileV2,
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

const profile: PresentationProfileV2 = {
  schemaVersion: 2,
  id: 'profile',
  interactionMode: 'direct',
  projectionSwitcher: true,
  initialView: { center: [0, 0], zoom: 1, projection: 'mercator' },
  mapPresentation: {
    type: 'swipe',
    left: { label: 'Left', overlays: ['overlay-bottom', 'overlay-top'] },
    right: { label: 'Right', overlays: ['overlay-top'] },
  },
  initialMapState: { overlays: ['overlay-bottom', 'overlay-top'] },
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

describe('v2 map state and composition resolution', () => {
  it('uses the profile base before the map default and preserves definition overlay order', () => {
    const state = resolveMapState(
      definition,
      { ...profile, initialMapState: { base: 'base-alternate', overlays: ['overlay-bottom', 'overlay-top'] } },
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

  it('composes one shared base and filters globally active overlays per swipe side', () => {
    const composition = resolveMapComposition(definition, profile, '/profile.json')

    expect(composition.base.id).toBe('base-default')
    expect(composition.layers.map((layer) => layer.id)).toEqual([
      'base-default',
      'overlay-top',
      'overlay-bottom',
    ])
    expect(composition.swipe?.left.layers.map((layer) => layer.id)).toEqual([
      'base-default',
      'overlay-top',
      'overlay-bottom',
    ])
    expect(composition.swipe?.right.layers.map((layer) => layer.id)).toEqual([
      'base-default',
      'overlay-top',
    ])
    expect(composition.swipe?.left.base).toBe(composition.swipe?.right.base)
    expect(composition.swipe?.left.label).toBe('Left')
    expect(composition.swipe?.right.label).toBe('Right')
  })

  it('allows the same overlay in both swipe memberships', () => {
    const composition = resolveMapComposition(definition, profile, '/profile.json')
    const leftOverlayIds = composition.swipe?.left.overlays.map((layer) => layer.id)
    const rightOverlayIds = composition.swipe?.right.overlays.map((layer) => layer.id)

    expect(leftOverlayIds).toContain('overlay-top')
    expect(rightOverlayIds).toContain('overlay-top')
  })

  it('resolves global feature visibility and independent swipe membership', () => {
    const featureProfile: PresentationProfileV2 = {
      ...profile,
      mapPresentation: {
        type: 'swipe',
        left: { label: 'Places', overlays: [], featureLayers: ['places'] },
        right: { label: 'Routes', overlays: [], featureLayers: ['routes'] },
      },
      initialMapState: { overlays: [] },
      initialFeatureState: { visible: ['places', 'routes'] },
    }

    const state = resolveMapState(definition, featureProfile, '/profile.json', featureDefinition)
    const composition = resolveMapComposition(
      definition,
      featureProfile,
      '/profile.json',
      'en',
      featureDefinition,
    )

    expect(state.featureOrder).toEqual(['places', 'routes'])
    expect(state.featureIds).toEqual(['places', 'routes'])
    expect(composition.swipe?.left.features.map((layer) => layer.id)).toEqual(['places'])
    expect(composition.swipe?.right.features.map((layer) => layer.id)).toEqual(['routes'])

    const store = createMapState(definition, featureProfile, '/profile.json', 'en', featureDefinition)
    store.setFeatureVisible('routes', false)
    expect(store.getComposition().features.map((layer) => layer.id)).toEqual(['places'])
    expect(store.getComposition().swipe?.right.features).toEqual([])
  })

  it('reports contextual errors for missing or role-incompatible base choices', () => {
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
  })

  it('exposes a subscribable state store for base replacement and overlay toggles', () => {
    const store = createMapState(definition, profile, '/profile.json')
    const listener = vi.fn()
    const unsubscribe = store.subscribe(listener)

    store.setBase('base-alternate')
    store.setOverlayVisible('overlay-top', false)

    expect(store.getState()).toEqual({
      baseId: 'base-alternate',
      overlayIds: ['overlay-bottom'],
      overlayOrder: ['overlay-top', 'overlay-bottom'],
      overlayOpacityOverridesById: {},
      featureIds: [],
      featureOrder: [],
    })
    expect(store.getComposition().layers.map((layer) => layer.id)).toEqual([
      'base-alternate',
      'overlay-bottom',
    ])
    expect(listener).toHaveBeenCalledTimes(2)

    unsubscribe()
    store.setOverlayVisible('overlay-top', true)
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('preserves custom order when visibility changes and restores hidden positions', () => {
    const store = createMapState(definition, profile, '/profile.json')

    store.moveOverlay('overlay-top', 'up')
    store.setOverlayVisible('overlay-bottom', false)

    expect(store.getState().overlayOrder).toEqual(['overlay-bottom', 'overlay-top'])
    expect(store.getState().overlayIds).toEqual(['overlay-top'])

    store.setOverlayVisible('overlay-bottom', true)
    expect(store.getComposition().layers.map((layer) => layer.id)).toEqual([
      'base-default',
      'overlay-bottom',
      'overlay-top',
    ])
  })

  it('tracks raster opacity overrides and leaves configured defaults intact', () => {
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
    store.setOverlayOpacity('overlay-top', 0.65)
    expect(store.getState().overlayOpacityOverridesById).toEqual({ 'overlay-top': 0.65 })
    expect(store.getComposition().effectiveOpacityByLayerId['overlay-top']).toBe(0.65)

    store.resetOverlayOpacity('overlay-top')
    expect(store.getState().overlayOpacityOverridesById).toEqual({})
    expect(store.getComposition().effectiveOpacityByLayerId['overlay-top']).toBe(0.4)
  })

  it('rejects opacity changes for hillshade and invalid values', () => {
    const store = createMapState(definition, profile, '/profile.json')

    expect(() => store.setOverlayOpacity('overlay-bottom', 0.5)).toThrow(
      'does not support opacity',
    )
    expect(() => store.setOverlayOpacity('overlay-top', 1.1)).toThrow(
      'between 0 and 1',
    )
  })
})
