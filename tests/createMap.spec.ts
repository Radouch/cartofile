import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import type { MapDefinitionV2, PresentationProfileV2 } from '@/runtime/types'

const mapDefinition: MapDefinitionV2 = {
  schemaVersion: 2,
  id: 'test-map',
  defaultBase: 'standard',
  layers: [
    {
      id: 'standard',
      title: 'Standard',
      role: 'base',
      type: 'raster-xyz',
      tiles: ['https://example.test/{z}/{x}/{y}.png'],
      attribution: 'Standard provider',
    },
    {
      id: 'alternate',
      title: 'Alternate',
      role: 'base',
      type: 'raster-xyz',
      tiles: ['https://example.test/{z}/{x}/{y}.png'],
      attribution: 'Alternate provider',
    },
    {
      id: 'imagery',
      title: 'Imagery',
      role: 'overlay',
      type: 'raster-xyz',
      tiles: ['https://example.test/{z}/{x}/{y}.png'],
      attribution: 'Imagery provider',
    },
    {
      id: 'terrain',
      title: 'Terrain',
      role: 'overlay',
      type: 'hillshade',
      tiles: ['https://example.test/{z}/{x}/{y}.png'],
      attribution: 'Terrain provider',
      encoding: 'terrarium',
    },
  ],
}

const singleProfile: PresentationProfileV2 = {
  schemaVersion: 2,
  id: 'single-profile',
  interactionMode: 'cooperative',
  projectionSwitcher: true,
  initialView: {
    center: [12, 49],
    zoom: 8,
    projection: 'globe',
  },
  mapPresentation: { type: 'single' },
  initialMapState: { base: 'standard', overlays: ['imagery', 'terrain'] },
}

const swipeProfile: PresentationProfileV2 = {
  ...singleProfile,
  id: 'swipe-profile',
  mapPresentation: {
    type: 'swipe',
    left: { label: 'Left view', overlays: ['imagery', 'terrain'] },
    right: { label: 'Right view', overlays: ['imagery'] },
  },
}

const localizedMapDefinition: MapDefinitionV2 = {
  ...mapDefinition,
  layers: [
    { ...mapDefinition.layers[0]!, title: { en: 'Standard', cs: 'Podkladová' } },
    { ...mapDefinition.layers[1]!, title: { en: 'Alternate', cs: 'Alternativní' } },
    { ...mapDefinition.layers[2]!, title: { en: 'Imagery', cs: 'Snímky' } },
    { ...mapDefinition.layers[3]!, title: { en: 'Terrain', cs: 'Terén' } },
  ],
}

const localizedSwipeProfile: PresentationProfileV2 = {
  ...swipeProfile,
  locale: 'cs',
  mapPresentation: {
    type: 'swipe',
    left: { label: { en: 'Left view', cs: 'Levý pohled' }, overlays: ['imagery', 'terrain'] },
    right: { label: { en: 'Right view', cs: 'Pravý pohled' }, overlays: ['imagery'] },
  },
}

const {
  disposeControllers,
  loadMapDefinition,
  loadPresentationProfile,
  setProjectionControllers,
  createViewportController,
  viewportInstances,
} = vi.hoisted(() => {
  type Camera = {
    center: [number, number]
    zoom: number
    bearing: number
    pitch: number
  }
  type ControllerOptions = {
    callbacks: {
      onReady(): void
      onWarning(warning: { kind: 'tiles' | 'featureSymbols' | 'map'; message: string }): void
      onFatal(error: Error): void
      onCameraChange?(camera: Camera): void
    }
  }
  type Viewport = {
    options: ControllerOptions & { interactive: boolean; layers: unknown }
    setComposition: ReturnType<typeof vi.fn>
    setLayers: ReturnType<typeof vi.fn>
    setCamera: ReturnType<typeof vi.fn>
    getCamera: ReturnType<typeof vi.fn>
    resize: ReturnType<typeof vi.fn>
    zoomIn: ReturnType<typeof vi.fn>
    zoomOut: ReturnType<typeof vi.fn>
    setProjection: ReturnType<typeof vi.fn>
    setHighlight: ReturnType<typeof vi.fn>
    dispose: ReturnType<typeof vi.fn>
  }

  const viewportInstances: Viewport[] = []
  const disposeControllers = vi.fn()
  const setProjectionControllers = vi.fn()
  const createViewportController = vi.fn((options: ControllerOptions & { interactive: boolean; layers: unknown }) => {
    let camera: Camera = { center: [12, 49], zoom: 8, bearing: 0, pitch: 0 }
    const viewport: Viewport = {
      options,
      setComposition: vi.fn(),
      setLayers: vi.fn(),
      setCamera: vi.fn((nextCamera: Camera) => {
        camera = nextCamera
      }),
      getCamera: vi.fn(() => camera),
      resize: vi.fn(),
      zoomIn: vi.fn(),
      zoomOut: vi.fn(),
      setProjection: setProjectionControllers,
      setHighlight: vi.fn(),
      dispose: disposeControllers,
    }
    viewportInstances.push(viewport)
    options.callbacks.onReady()
    return viewport
  })

  return {
    disposeControllers,
    loadMapDefinition: vi.fn(),
    loadPresentationProfile: vi.fn(),
    setProjectionControllers,
    createViewportController,
    viewportInstances,
  }
})

vi.mock('@/runtime/configuration/loadMapDefinition', () => ({ loadMapDefinition }))
vi.mock('@/runtime/configuration/loadPresentationProfile', () => ({
  ProfileConfigurationError: class ProfileConfigurationError extends Error {
    constructor(resource: string, path: string, message: string) {
      super(`${resource} ${path}: ${message}`)
    }
  },
  loadPresentationProfile,
}))
vi.mock('@/runtime/maplibre/viewportController', () => ({ createViewportController }))

import { createMap } from '@/runtime/createMap'

const validOptions = { mapDefinition: '/map.json', profile: '/profile.json' }

describe('createMap', () => {
  beforeEach(() => {
    viewportInstances.splice(0)
    createViewportController.mockClear()
    disposeControllers.mockClear()
    setProjectionControllers.mockClear()
    loadMapDefinition.mockReset().mockResolvedValue(mapDefinition)
    loadPresentationProfile.mockReset().mockResolvedValue(singleProfile)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      right: 600,
      bottom: 400,
      left: 0,
      width: 600,
      height: 400,
      toJSON: () => ({}),
    })
  })

  it('requires an HTML element container', () => {
    expect(() => createMap(null as unknown as HTMLElement, validOptions)).toThrow(TypeError)
  })

  it('requires both configuration resources', () => {
    const container = document.createElement('div')
    expect(() => createMap(container, { profile: '/profile.json' } as never)).toThrow(
      'createMap options.mapDefinition must identify a map definition',
    )
    expect(() => createMap(container, { mapDefinition: '/map.json' } as never)).toThrow(
      'createMap options.profile must identify a presentation profile',
    )
  })

  it('loads v2 resources and creates one viewport for a single presentation', async () => {
    const container = document.createElement('div')
    container.setAttribute('aria-label', 'Configured test map')
    const map = createMap(container, {
      mapDefinition: './maps/test.json',
      profile: './profiles/test.json',
    })

    await expect(map.ready).resolves.toBeUndefined()
    expect(loadMapDefinition).toHaveBeenCalledWith(
      './maps/test.json',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    )
    expect(loadPresentationProfile).toHaveBeenCalledWith(
      './profiles/test.json',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    )
    expect(createViewportController).toHaveBeenCalledOnce()
    expect(createViewportController).toHaveBeenCalledWith(
      expect.objectContaining({
        initialView: singleProfile.initialView,
        interactionMode: 'cooperative',
        accessibleName: 'Configured test map',
        interactive: true,
        layers: expect.objectContaining({
          layers: [mapDefinition.layers[0], mapDefinition.layers[2], mapDefinition.layers[3]],
        }),
      }),
    )
    expect(container.hasAttribute('aria-label')).toBe(false)
    expect(container.textContent).toContain('Basemap')
    expect(container.textContent).toContain('Overlay layers')
    expect(container.textContent).toContain('Standard provider')
  })

  it('credits CartoFile before the layer providers in the attribution line', async () => {
    const container = document.createElement('div')
    const map = createMap(container, validOptions)

    await expect(map.ready).resolves.toBeUndefined()
    const attribution = container.querySelector('.map-presentation__attribution')
    const credit = attribution?.querySelector('a')
    expect(credit?.textContent).toBe('CartoFile')
    expect(credit?.getAttribute('href')).toBe('https://github.com/Radouch/cartofile')
    expect(credit?.getAttribute('target')).toBe('_blank')
    expect(credit?.getAttribute('rel')).toBe('noopener noreferrer')
    expect(attribution?.textContent?.trim()).toMatch(/^CartoFile · Standard provider/)
  })

  it('credits CartoFile once in a swipe presentation', async () => {
    loadPresentationProfile.mockResolvedValueOnce(swipeProfile)
    const container = document.createElement('div')
    const map = createMap(container, validOptions)

    await expect(map.ready).resolves.toBeUndefined()
    const attributions = container.querySelectorAll('.map-presentation__attribution')
    expect(attributions).toHaveLength(1)
    expect(attributions[0]?.querySelectorAll('a')).toHaveLength(1)
    expect(attributions[0]?.textContent?.trim()).toMatch(/^CartoFile · /)
  })

  it('passes the profile click tolerance to the map, and leaves the default when it is missing', async () => {
    loadPresentationProfile.mockResolvedValueOnce({ ...singleProfile, clickTolerance: 14 })
    const configured = createMap(document.createElement('div'), validOptions)
    await configured.ready
    expect(createViewportController).toHaveBeenLastCalledWith(expect.objectContaining({ clickTolerance: 14 }))
    configured.dispose()

    const plain = createMap(document.createElement('div'), validOptions)
    await plain.ready
    expect(createViewportController.mock.lastCall?.[0]).not.toHaveProperty('clickTolerance')
    plain.dispose()
  })

  it('uses the profile locale for shared UI and map-owned content', async () => {
    loadMapDefinition.mockResolvedValueOnce(localizedMapDefinition)
    loadPresentationProfile.mockResolvedValueOnce(localizedSwipeProfile)
    const container = document.createElement('div')
    const map = createMap(container, validOptions)

    await expect(map.ready).resolves.toBeUndefined()

    expect(container.querySelector('.map-runtime-root')?.getAttribute('lang')).toBe('cs')
    expect(container.textContent).toContain('Podkladová mapa')
    expect(container.textContent).toContain('Překryvné vrstvy')
    expect(container.textContent).toContain('Levý pohled')
    expect(container.textContent).toContain('Snímky')
    expect(container.textContent).toContain('Šedé polární oblasti')
    expect(createViewportController).toHaveBeenCalledWith(
      expect.objectContaining({
        accessibleName: 'Interaktivní mapa',
        locale: expect.objectContaining({
          'CooperativeGesturesHandler.WindowsHelpText': expect.stringContaining('Pro přiblížení'),
        }),
      }),
    )
  })

  it('creates two synchronized viewports and keeps the secondary pane hidden from assistive technology', async () => {
    loadPresentationProfile.mockResolvedValueOnce(swipeProfile)
    const container = document.createElement('div')
    const map = createMap(container, validOptions)

    await expect(map.ready).resolves.toBeUndefined()
    expect(createViewportController).toHaveBeenCalledTimes(2)
    expect(createViewportController).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        interactive: true,
        layers: expect.objectContaining({
          layers: [mapDefinition.layers[0], mapDefinition.layers[2], mapDefinition.layers[3]],
        }),
      }),
    )
    expect(createViewportController).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        interactive: false,
        layers: expect.objectContaining({
          layers: [mapDefinition.layers[0], mapDefinition.layers[2]],
        }),
      }),
    )
    expect(container.textContent).toContain('Left view')
    expect(container.textContent).toContain('Right view')
    expect(container.querySelector('[aria-hidden="true"][inert]')).not.toBeNull()
  })

  it('updates the single viewport when shared base and overlay state changes', async () => {
    const container = document.createElement('div')
    const map = createMap(container, validOptions)
    await map.ready

    container.querySelector<HTMLButtonElement>('[data-map-base-id="alternate"]')?.click()
    await nextTick()
    expect(viewportInstances[0]?.setComposition).toHaveBeenLastCalledWith(
      expect.objectContaining({ base: mapDefinition.layers[1] }),
    )

    const overlayControl = container.querySelector<HTMLDetailsElement>('.map-control--overlays')
    if (overlayControl) overlayControl.open = true
    const terrain = container.querySelector<HTMLInputElement>('[data-map-overlay-id="terrain"]')
    expect(terrain).not.toBeNull()
    expect(terrain?.disabled).toBe(false)
    if (terrain) {
      terrain.checked = false
      terrain.dispatchEvent(new Event('change', { bubbles: true }))
    }
    await nextTick()
    expect(viewportInstances[0]?.setComposition).toHaveBeenLastCalledWith(
      expect.objectContaining({
        layers: [mapDefinition.layers[1], mapDefinition.layers[2]],
      }),
    )
  })

  it('updates both swipe panes from shared base and globally visible overlays', async () => {
    loadPresentationProfile.mockResolvedValueOnce(swipeProfile)
    const container = document.createElement('div')
    const map = createMap(container, validOptions)
    await map.ready

    container.querySelector<HTMLButtonElement>('[data-map-base-id="alternate"]')?.click()
    await nextTick()
    expect(viewportInstances[0]?.setLayers).toHaveBeenLastCalledWith(
      expect.objectContaining({ layers: [mapDefinition.layers[1], mapDefinition.layers[2], mapDefinition.layers[3]] }),
    )
    expect(viewportInstances[1]?.setLayers).toHaveBeenLastCalledWith(
      expect.objectContaining({ layers: [mapDefinition.layers[1], mapDefinition.layers[2]] }),
    )

    const overlayControl = container.querySelector<HTMLDetailsElement>('.map-control--overlays')
    if (overlayControl) overlayControl.open = true
    const imagery = container.querySelector<HTMLInputElement>('[data-map-overlay-id="imagery"]')
    expect(imagery).not.toBeNull()
    if (imagery) {
      imagery.checked = false
      imagery.dispatchEvent(new Event('change', { bubbles: true }))
    }
    await nextTick()
    expect(viewportInstances[0]?.setLayers).toHaveBeenLastCalledWith(
      expect.objectContaining({ layers: [mapDefinition.layers[1], mapDefinition.layers[3]] }),
    )
    expect(viewportInstances[1]?.setLayers).toHaveBeenLastCalledWith(
      expect.objectContaining({ layers: [mapDefinition.layers[1]] }),
    )
  })

  it('shares overlay opacity and order changes across swipe panes', async () => {
    loadPresentationProfile.mockResolvedValueOnce(swipeProfile)
    const container = document.createElement('div')
    const map = createMap(container, validOptions)
    await map.ready

    const imageryOpacity = container.querySelector<HTMLInputElement>(
      '[data-map-overlay-opacity-id="imagery"]',
    )
    if (imageryOpacity) {
      imageryOpacity.value = '0.3'
      imageryOpacity.dispatchEvent(new Event('input', { bubbles: true }))
    }
    await nextTick()

    expect(viewportInstances[0]?.setLayers).toHaveBeenLastCalledWith(
      expect.objectContaining({
        effectiveOpacityByLayerId: expect.objectContaining({ imagery: 0.3 }),
      }),
    )
    expect(viewportInstances[1]?.setLayers).toHaveBeenLastCalledWith(
      expect.objectContaining({
        effectiveOpacityByLayerId: expect.objectContaining({ imagery: 0.3 }),
      }),
    )

    container.querySelector<HTMLButtonElement>('[data-map-overlay-move-up="imagery"]')?.click()
    await nextTick()
    expect(viewportInstances[0]?.setLayers).toHaveBeenLastCalledWith(
      expect.objectContaining({
        layers: [mapDefinition.layers[0], mapDefinition.layers[3], mapDefinition.layers[2]],
      }),
    )
    expect(viewportInstances[1]?.setLayers).toHaveBeenLastCalledWith(
      expect.objectContaining({ layers: [mapDefinition.layers[0], mapDefinition.layers[2]] }),
    )
  })

  it('exposes raster opacity and accessible reorder controls while excluding hillshade opacity', async () => {
    const container = document.createElement('div')
    const map = createMap(container, validOptions)
    await map.ready

    const imageryOpacity = container.querySelector<HTMLInputElement>(
      '[data-map-overlay-opacity-id="imagery"]',
    )
    const terrainOpacity = container.querySelector<HTMLInputElement>(
      '[data-map-overlay-opacity-id="terrain"]',
    )
    const imageryMoveUp = container.querySelector<HTMLButtonElement>(
      '[data-map-overlay-move-up="imagery"]',
    )
    const terrainMoveUp = container.querySelector<HTMLButtonElement>(
      '[data-map-overlay-move-up="terrain"]',
    )

    expect(imageryOpacity).not.toBeNull()
    expect(terrainOpacity).toBeNull()
    expect(imageryMoveUp?.disabled).toBe(false)
    expect(terrainMoveUp?.disabled).toBe(true)

    if (imageryOpacity) {
      imageryOpacity.value = '0.35'
      imageryOpacity.dispatchEvent(new Event('input', { bubbles: true }))
    }
    await nextTick()
    expect(viewportInstances[0]?.setComposition).toHaveBeenLastCalledWith(
      expect.objectContaining({
        effectiveOpacityByLayerId: expect.objectContaining({ imagery: 0.35 }),
      }),
    )

    imageryMoveUp?.click()
    await nextTick()
    expect(viewportInstances[0]?.setComposition).toHaveBeenLastCalledWith(
      expect.objectContaining({
        layers: [mapDefinition.layers[0], mapDefinition.layers[3], mapDefinition.layers[2]],
      }),
    )
  })

  it.each([
    ['single', singleProfile],
    ['swipe', swipeProfile],
  ])('allows dismissing tile warnings in %s presentations', async (_presentation, profile) => {
    loadPresentationProfile.mockResolvedValueOnce(profile)
    const container = document.createElement('div')
    const map = createMap(container, validOptions)

    await map.ready
    viewportInstances[0]?.options.callbacks.onWarning({ kind: 'tiles', message: 'Tile unavailable' })
    await nextTick()

    expect(container.querySelector('.map-presentation__warning')?.textContent).toContain(
      'Some map tiles could not be loaded.',
    )
    const dismissButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Dismiss map warning"]',
    )
    expect(dismissButton).not.toBeNull()

    dismissButton?.click()
    await nextTick()

    expect(container.querySelector('.map-presentation__warning')).toBeNull()
  })

  it.each([
    ['featureSymbols', 'Some map symbols could not be loaded; simple markers are shown instead.'],
    ['map', 'Part of the map could not be loaded.'],
  ] as const)('describes %s warnings with their own text', async (kind, text) => {
    const container = document.createElement('div')
    const map = createMap(container, validOptions)

    await map.ready
    viewportInstances[0]?.options.callbacks.onWarning({ kind, message: 'Detail' })
    await nextTick()

    const warning = container.querySelector('.map-presentation__warning')
    expect(warning?.textContent).toContain(text)
    expect(warning?.textContent).not.toContain('map tiles')
  })

  it('rejects readiness and renders a local configuration error', async () => {
    const error = new Error('/maps/broken.json /layers/0/type: invalid value')
    loadMapDefinition.mockRejectedValueOnce(error)
    const container = document.createElement('div')
    const map = createMap(container, validOptions)

    await expect(map.ready).rejects.toBe(error)
    expect(container.textContent).toContain('Map configuration could not be loaded')
    expect(container.textContent).toContain('/layers/0/type')
  })

  it('reports an unknown layer reference with its profile path', async () => {
    loadPresentationProfile.mockResolvedValueOnce({
      ...singleProfile,
      initialMapState: { base: 'missing', overlays: [] },
    })
    const container = document.createElement('div')
    const map = createMap(container, validOptions)

    await expect(map.ready).rejects.toThrow('/initialMapState/base')
    expect(container.textContent).toContain('unknown map layer')
  })

  it('disposes the viewport and restores the host accessibility name', async () => {
    const container = document.createElement('div')
    container.setAttribute('aria-label', 'Reusable map host')
    const map = createMap(container, validOptions)
    await map.ready

    map.dispose()
    map.dispose()

    expect(disposeControllers).toHaveBeenCalledOnce()
    expect(container.childElementCount).toBe(0)
    expect(container.getAttribute('aria-label')).toBe('Reusable map host')
  })

  it('switches the single map projection through its viewport controller', async () => {
    const container = document.createElement('div')
    const map = createMap(container, validOptions)
    await map.ready
    const mercatorButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Show 2D Mercator map"]',
    )

    mercatorButton?.click()
    await nextTick()

    expect(setProjectionControllers).toHaveBeenCalledWith('mercator')
    expect(mercatorButton?.getAttribute('aria-pressed')).toBe('true')
  })

  it('shows the fixed polar no-data note only for the globe projection', async () => {
    const container = document.createElement('div')
    const map = createMap(container, validOptions)
    await map.ready
    await nextTick()

    expect(container.querySelector('.map-presentation__polar-note')).not.toBeNull()
    expect(container.textContent).toContain('Gray polar caps')

    const mercatorButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Show 2D Mercator map"]',
    )
    mercatorButton?.click()
    await nextTick()

    expect(container.querySelector('.map-presentation__polar-note')).toBeNull()
  })

  it('hides the projection control when the profile disables it', async () => {
    loadPresentationProfile.mockResolvedValueOnce({ ...singleProfile, projectionSwitcher: false })
    const container = document.createElement('div')
    const map = createMap(container, validOptions)

    await map.ready
    expect(container.querySelector('[aria-label="Map projection"]')).toBeNull()
    expect(container.querySelector('.map-presentation__polar-note')).not.toBeNull()
  })

  it('rejects readiness when disposed during configuration loading', async () => {
    loadPresentationProfile.mockReturnValueOnce(new Promise(() => {}))
    const container = document.createElement('div')
    const map = createMap(container, validOptions)

    map.dispose()
    await expect(map.ready).rejects.toThrow('Map was disposed before it became ready')
  })
})
