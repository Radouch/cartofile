import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { version } from '../package.json'

import type { MapDefinitionV2, PresentationProfileV3 } from '@/runtime/types'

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

const singleProfile: PresentationProfileV3 = {
  schemaVersion: 3,
  id: 'single-profile',
  interactionMode: 'cooperative',
  projectionSwitcher: true,
  initialView: {
    center: [12, 49],
    zoom: 8,
    projection: 'globe',
  },
  initialMapState: { base: 'standard', overlays: ['imagery', 'terrain'] },
}

const swipeProfile: PresentationProfileV3 = {
  ...singleProfile,
  id: 'swipe-profile',
  widgets: {
    swipe: {
      enabled: true,
      initiallyActive: true,
      allowLayerSelection: true,
      left: { label: 'Left view' },
      right: { label: 'Right view', base: 'standard', overlays: ['imagery'] },
    },
  },
}

const toggleableSwipeProfile: PresentationProfileV3 = {
  ...singleProfile,
  id: 'toggleable-swipe-profile',
  widgets: {
    swipe: {
      enabled: true,
      initiallyActive: false,
      allowLayerSelection: true,
      left: { label: 'Main view' },
      right: { label: 'Compare view', base: 'alternate', overlays: [] },
    },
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

const localizedSwipeProfile: PresentationProfileV3 = {
  ...swipeProfile,
  locale: 'cs',
  widgets: {
    swipe: {
      enabled: true,
      initiallyActive: true,
      left: { label: { en: 'Left view', cs: 'Levý pohled' } },
      right: { label: { en: 'Right view', cs: 'Pravý pohled' }, overlays: ['imagery'] },
    },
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
    setMeasurement: ReturnType<typeof vi.fn>
    setGraticule: ReturnType<typeof vi.fn>
    setPlacing: ReturnType<typeof vi.fn>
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
      setMeasurement: vi.fn(),
      setGraticule: vi.fn(),
      setPlacing: vi.fn(),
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

function mapContent(container: HTMLElement): HTMLElement {
  const surface = container.firstElementChild?.shadowRoot?.querySelector<HTMLElement>('.cartofile-surface')
  if (!surface) throw new Error('Missing isolated CartoFile surface')
  return surface
}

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

  it('returns both panes to the profile extent even when opening a different URL view', async () => {
    const original = window.location.href
    const url = new URL(original)
    url.searchParams.set('cf-view', '[10,20,4,"mercator"]')
    window.history.replaceState(null, '', url)
    loadPresentationProfile.mockResolvedValueOnce({
      ...swipeProfile, allowLayerReorder: false,
    })
    const container = document.createElement('div')
    const map = createMap(container, { ...validOptions, syncUrl: true })
    try {
      await map.ready
      await nextTick()
      const root = mapContent(container)
      expect(root.querySelector('.swipe-divider__side-label--left')?.textContent).toBe('Left view')
      expect(root.querySelector('[data-map-overlay-reorder]')).toBeNull()
      root.querySelector<HTMLButtonElement>('[data-map-base-id="alternate"]')!.click()
      await nextTick()
      root.querySelector<HTMLButtonElement>('[aria-label="Return to initial extent"]')!.click()
      await nextTick()
      expect(viewportInstances).toHaveLength(2)
      for (const pane of viewportInstances) {
        expect(pane.setCamera).toHaveBeenLastCalledWith({ center: [12, 49], zoom: 8, bearing: 0, pitch: 0 })
      }
      expect(root.querySelector('[data-map-base-id="alternate"]')?.getAttribute('aria-pressed')).toBe('true')
      expect(root.querySelector('[aria-label="Show 2D Mercator map"]')?.getAttribute('aria-pressed')).toBe('true')
      root.querySelector<HTMLButtonElement>('.map-layer-reset')!.click()
      await nextTick()
      expect(root.querySelector('[data-map-base-id="standard"]')?.getAttribute('aria-pressed')).toBe('true')
      expect(root.querySelector('[aria-label="Show 3D globe"]')?.getAttribute('aria-pressed')).toBe('true')
    } finally {
      map.dispose()
      window.history.replaceState(null, '', original)
    }
  })

  it('tracks fullscreen changes on its own shadow root and handles rejected requests', async () => {
    const container = document.createElement('div')
    const doc = document
    const saved = Object.getOwnPropertyDescriptor(doc, 'fullscreenEnabled')
    const request = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'requestFullscreen')
    const enter = vi.fn().mockRejectedValueOnce(new Error('Denied'))
    Object.defineProperty(doc, 'fullscreenEnabled', { configurable: true, value: true })
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { configurable: true, value: enter })
    const map = createMap(container, validOptions)
    try {
      await map.ready
      await nextTick()
      const host = mapContent(container)
      const target = host.querySelector<HTMLElement>('.map-presentation')!
      const button = host.querySelector<HTMLButtonElement>('[aria-label="Full screen"]')!
      button.click()
      await Promise.resolve()
      await nextTick()
      expect(enter).toHaveBeenCalledOnce()
      expect(host.textContent).toContain('Full screen is unavailable.')
      Object.defineProperty(target.getRootNode(), 'fullscreenElement', { configurable: true, value: target })
      doc.dispatchEvent(new Event('fullscreenchange'))
      await nextTick()
      expect(button.getAttribute('aria-label')).toBe('Exit full screen')
      expect(host.textContent).not.toContain('Full screen is unavailable.')
      Reflect.deleteProperty(target.getRootNode(), 'fullscreenElement')
      doc.dispatchEvent(new Event('fullscreenchange'))
      await nextTick()
      expect(button.getAttribute('aria-label')).toBe('Full screen')
    } finally {
      map.dispose()
      if (saved) Object.defineProperty(doc, 'fullscreenEnabled', saved)
      else Reflect.deleteProperty(doc, 'fullscreenEnabled')
      if (request) Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', request)
      else Reflect.deleteProperty(HTMLElement.prototype, 'requestFullscreen')
    }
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
    expect(mapContent(container).textContent).toContain('Basemap')
    expect(mapContent(container).textContent).toContain('Overlay layers')
    expect(mapContent(container).textContent).toContain('Standard provider')
  })

  it('shows the CartoFile package version before layer providers in the attribution line', async () => {
    const container = document.createElement('div')
    const map = createMap(container, validOptions)

    await expect(map.ready).resolves.toBeUndefined()
    const attribution = mapContent(container).querySelector('.map-presentation__attribution')
    const credit = attribution?.querySelector('a')
    expect(credit?.textContent).toBe(`CartoFile ${version}`)
    expect(credit?.getAttribute('href')).toBe('https://github.com/Radouch/cartofile')
    expect(credit?.getAttribute('target')).toBe('_blank')
    expect(credit?.getAttribute('rel')).toBe('noopener noreferrer')
    expect(attribution?.textContent?.trim().startsWith(`CartoFile ${version} · Standard provider`)).toBe(true)
  })

  it('credits CartoFile once in a swipe presentation', async () => {
    loadPresentationProfile.mockResolvedValueOnce(swipeProfile)
    const container = document.createElement('div')
    const map = createMap(container, validOptions)

    await expect(map.ready).resolves.toBeUndefined()
    const attributions = mapContent(container).querySelectorAll('.map-presentation__attribution')
    expect(attributions).toHaveLength(1)
    expect(attributions[0]?.querySelectorAll('a')).toHaveLength(1)
    expect(attributions[0]?.textContent?.trim().startsWith(`CartoFile ${version} · `)).toBe(true)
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

    expect(mapContent(container).querySelector('.map-runtime-root')?.getAttribute('lang')).toBe('cs')
    expect(mapContent(container).textContent).toContain('Podkladová mapa')
    expect(mapContent(container).textContent).toContain('Překryvné vrstvy')
    expect(mapContent(container).querySelector('[role="separator"]')?.getAttribute('aria-valuetext')).toContain('Levý pohled')
    expect(mapContent(container).textContent).toContain('Snímky')
    expect(mapContent(container).textContent).toContain('Šedé polární oblasti')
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
        interactive: true,
        layers: expect.objectContaining({
          layers: [mapDefinition.layers[0], mapDefinition.layers[2]],
        }),
      }),
    )
    const divider = mapContent(container).querySelector('[role="separator"]')!
    expect(divider.querySelector('.swipe-divider__side-label--left[aria-hidden="true"]')?.textContent).toBe('Left view')
    expect(divider.querySelector('.swipe-divider__side-label--right[aria-hidden="true"]')?.textContent).toBe('Right view')
    expect(divider.getAttribute('aria-valuetext')).toContain('Left view')
    expect(divider.getAttribute('aria-valuetext')).toContain('Right view')
    expect(mapContent(container).querySelector('[aria-hidden="true"][inert]')).not.toBeNull()
  })

  it('updates the single viewport when shared base and overlay state changes', async () => {
    const container = document.createElement('div')
    const map = createMap(container, validOptions)
    await map.ready

    mapContent(container).querySelector<HTMLButtonElement>('[data-map-base-id="alternate"]')?.click()
    await nextTick()
    expect(viewportInstances[0]?.setLayers).toHaveBeenLastCalledWith(
      expect.objectContaining({ base: mapDefinition.layers[1] }),
    )

    const overlayControl = mapContent(container).querySelector<HTMLDetailsElement>('.map-control--overlays')
    if (overlayControl) overlayControl.open = true
    const terrain = mapContent(container).querySelector<HTMLInputElement>('[data-map-overlay-id="terrain"]')
    expect(terrain).not.toBeNull()
    expect(terrain?.disabled).toBe(false)
    if (terrain) {
      terrain.checked = false
      terrain.dispatchEvent(new Event('change', { bubbles: true }))
    }
    await nextTick()
    expect(viewportInstances[0]?.setLayers).toHaveBeenLastCalledWith(
      expect.objectContaining({
        layers: [mapDefinition.layers[1], mapDefinition.layers[2]],
      }),
    )
  })

  it('updates left pane from MapLayerPanel while keeping right pane independent, and lets SwipeWidgetPanel edit right layers directly', async () => {
    loadPresentationProfile.mockResolvedValueOnce(swipeProfile)
    const container = document.createElement('div')
    const map = createMap(container, validOptions)
    await map.ready

    mapContent(container).querySelector<HTMLButtonElement>('[data-map-base-id="alternate"]')?.click()
    await nextTick()
    expect(viewportInstances[0]?.setLayers).toHaveBeenLastCalledWith(
      expect.objectContaining({ layers: [mapDefinition.layers[1], mapDefinition.layers[2], mapDefinition.layers[3]] }),
    )
    expect(viewportInstances[1]?.setLayers).not.toHaveBeenCalled()

    const overlayControl = mapContent(container).querySelector<HTMLDetailsElement>('.map-control--overlays')
    if (overlayControl) overlayControl.open = true
    const imagery = mapContent(container).querySelector<HTMLInputElement>('[data-map-overlay-id="imagery"]')
    expect(imagery).not.toBeNull()
    if (imagery) {
      imagery.checked = false
      imagery.dispatchEvent(new Event('change', { bubbles: true }))
    }
    await nextTick()
    expect(viewportInstances[0]?.setLayers).toHaveBeenLastCalledWith(
      expect.objectContaining({ layers: [mapDefinition.layers[1], mapDefinition.layers[3]] }),
    )
    // Right pane still keeps its own imagery overlay without needing it enabled in MapLayerPanel
    expect(viewportInstances[1]?.setLayers).not.toHaveBeenCalled()

    // Open swipe panel via bottom-left button and change right basemap & overlays directly
    mapContent(container).querySelector<HTMLButtonElement>('[data-map-swipe-toggle]')?.click()
    await nextTick()
    mapContent(container).querySelector<HTMLButtonElement>('[data-map-swipe-base-id="alternate"]')?.click()
    await nextTick()
    expect(viewportInstances[1]?.setLayers).toHaveBeenLastCalledWith(
      expect.objectContaining({ layers: [mapDefinition.layers[1], mapDefinition.layers[2]] }),
    )

    const swipeTerrain = mapContent(container).querySelector<HTMLInputElement>('[data-map-swipe-overlay-id="terrain"]')
    if (swipeTerrain) {
      swipeTerrain.checked = true
      swipeTerrain.dispatchEvent(new Event('change', { bubbles: true }))
    }
    await nextTick()
    expect(viewportInstances[1]?.setLayers).toHaveBeenLastCalledWith(
      expect.objectContaining({
        layers: [mapDefinition.layers[1], mapDefinition.layers[2], mapDefinition.layers[3]],
      }),
    )
  })

  it('activates swipe lazily from the bottom-left button, collapses panel while staying active, and disposes secondary on turn-off', async () => {
    loadPresentationProfile.mockResolvedValueOnce(toggleableSwipeProfile)
    const container = document.createElement('div')
    const map = createMap(container, validOptions)
    await map.ready

    expect(createViewportController).toHaveBeenCalledTimes(1)
    expect(mapContent(container).querySelector('.swipe-divider')).toBeNull()

    const swipeButton = mapContent(container).querySelector<HTMLButtonElement>('[data-map-swipe-toggle]')
    expect(swipeButton).not.toBeNull()
    swipeButton?.click()
    await nextTick()
    await nextTick()

    expect(createViewportController).toHaveBeenCalledTimes(2)
    expect(mapContent(container).querySelector('.swipe-divider')).not.toBeNull()
    expect(mapContent(container).querySelector('.map-swipe-panel')).not.toBeNull()
    const tabs = mapContent(container).querySelectorAll('.map-swipe-panel [role="tab"]')
    expect([...tabs].map(tab => tab.textContent?.trim())).toEqual(['Left', 'Right'])

    // Collapsing panel hides settings but keeps swipe active
    mapContent(container).querySelector<HTMLButtonElement>('[data-map-swipe-hide]')?.click()
    await nextTick()
    expect(mapContent(container).querySelector('.map-swipe-panel')).toBeNull()
    expect(mapContent(container).querySelector('.swipe-divider')).not.toBeNull()

    // Clicking swipe button again reopens panel
    swipeButton?.click()
    await nextTick()
    expect(mapContent(container).querySelector('.map-swipe-panel')).not.toBeNull()

    // Turning off swipe disposes secondary viewport and removes divider
    mapContent(container).querySelector<HTMLButtonElement>('[data-map-swipe-turn-off]')?.click()
    await nextTick()
    expect(mapContent(container).querySelector('.map-swipe-panel')).toBeNull()
    expect(mapContent(container).querySelector('.swipe-divider')).toBeNull()
    expect(disposeControllers).toHaveBeenCalledTimes(1)
  })

  it('toggles swipe directly without opening a panel when allowLayerSelection is false', async () => {
    loadPresentationProfile.mockResolvedValueOnce({
      ...toggleableSwipeProfile,
      widgets: {
        swipe: {
          enabled: true,
          initiallyActive: false,
          allowLayerSelection: false,
          right: { base: 'alternate' },
        },
      },
    })
    const container = document.createElement('div')
    const map = createMap(container, validOptions)
    await map.ready

    const swipeButton = mapContent(container).querySelector<HTMLButtonElement>('[data-map-swipe-toggle]')
    expect(swipeButton?.getAttribute('aria-pressed')).toBe('false')

    swipeButton?.click()
    await nextTick()
    await nextTick()
    expect(swipeButton?.getAttribute('aria-pressed')).toBe('true')
    expect(mapContent(container).querySelector('.swipe-divider')).not.toBeNull()
    expect(mapContent(container).querySelector('.swipe-divider__side-label')).toBeNull()
    expect(mapContent(container).querySelector('.map-swipe-panel')).toBeNull()

    swipeButton?.click()
    await nextTick()
    expect(swipeButton?.getAttribute('aria-pressed')).toBe('false')
    expect(mapContent(container).querySelector('.swipe-divider')).toBeNull()
  })

  it('shares overlay opacity and order changes across swipe panes', async () => {
    loadPresentationProfile.mockResolvedValueOnce(swipeProfile)
    const container = document.createElement('div')
    const map = createMap(container, validOptions)
    await map.ready

    const imageryOpacity = mapContent(container).querySelector<HTMLInputElement>(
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

    mapContent(container).querySelector<HTMLButtonElement>('[data-map-overlay-reorder]')!.click()
    await nextTick()
    mapContent(container).querySelector<HTMLButtonElement>('[data-map-overlay-move-up="imagery"]')!.click()
    await nextTick()
    expect(viewportInstances[0]?.setLayers).toHaveBeenLastCalledWith(
      expect.objectContaining({
        layers: [mapDefinition.layers[0], mapDefinition.layers[3], mapDefinition.layers[2]],
      }),
    )
  })

  it('exposes raster opacity and accessible reorder controls while excluding hillshade opacity', async () => {
    const container = document.createElement('div')
    const map = createMap(container, validOptions)
    await map.ready

    const imageryOpacity = mapContent(container).querySelector<HTMLInputElement>(
      '[data-map-overlay-opacity-id="imagery"]',
    )
    const terrainOpacity = mapContent(container).querySelector<HTMLInputElement>(
      '[data-map-overlay-opacity-id="terrain"]',
    )
    expect(mapContent(container).querySelector('[data-map-overlay-move-up]')).toBeNull()
    const reorder = mapContent(container).querySelector<HTMLButtonElement>('[data-map-overlay-reorder]')!
    expect(reorder.getAttribute('aria-pressed')).toBe('false')
    reorder.click()
    await nextTick()
    expect(reorder.getAttribute('aria-pressed')).toBe('true')

    const imageryMoveUp = mapContent(container).querySelector<HTMLButtonElement>(
      '[data-map-overlay-move-up="imagery"]',
    )
    const terrainMoveUp = mapContent(container).querySelector<HTMLButtonElement>(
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
    expect(viewportInstances[0]?.setLayers).toHaveBeenLastCalledWith(
      expect.objectContaining({
        effectiveOpacityByLayerId: expect.objectContaining({ imagery: 0.35 }),
      }),
    )

    imageryMoveUp?.click()
    await nextTick()
    expect(viewportInstances[0]?.setLayers).toHaveBeenLastCalledWith(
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

    expect(mapContent(container).querySelector('.map-presentation__warning')?.textContent).toContain(
      'Some map tiles could not be loaded.',
    )
    const dismissButton = mapContent(container).querySelector<HTMLButtonElement>(
      'button[aria-label="Dismiss map warning"]',
    )
    expect(dismissButton).not.toBeNull()

    dismissButton?.click()
    await nextTick()

    expect(mapContent(container).querySelector('.map-presentation__warning')).toBeNull()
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

    const warning = mapContent(container).querySelector('.map-presentation__warning')
    expect(warning?.textContent).toContain(text)
    expect(warning?.textContent).not.toContain('map tiles')
  })

  it('rejects readiness and renders a local configuration error', async () => {
    const error = new Error('/maps/broken.json /layers/0/type: invalid value')
    loadMapDefinition.mockRejectedValueOnce(error)
    const container = document.createElement('div')
    const map = createMap(container, validOptions)

    await expect(map.ready).rejects.toBe(error)
    expect(mapContent(container).textContent).toContain('Map configuration could not be loaded')
    expect(mapContent(container).textContent).toContain('/layers/0/type')
  })

  it('reports an unknown layer reference with its profile path', async () => {
    loadPresentationProfile.mockResolvedValueOnce({
      ...singleProfile,
      initialMapState: { base: 'missing', overlays: [] },
    })
    const container = document.createElement('div')
    const map = createMap(container, validOptions)

    await expect(map.ready).rejects.toThrow('/initialMapState/base')
    expect(mapContent(container).textContent).toContain('unknown map layer')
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
    const mercatorButton = mapContent(container).querySelector<HTMLButtonElement>(
      'button[aria-label="Show 2D Mercator map"]',
    )

    mercatorButton?.click()
    await nextTick()

    expect(setProjectionControllers).toHaveBeenCalledWith('mercator')
    expect(mercatorButton?.getAttribute('aria-pressed')).toBe('true')
  })

  it('shows the polar no-data note only for the globe projection', async () => {
    const container = document.createElement('div')
    const map = createMap(container, validOptions)
    await map.ready
    await nextTick()

    expect(mapContent(container).querySelector('.map-presentation__polar-note')).not.toBeNull()
    expect(mapContent(container).textContent).toContain('Gray polar caps')

    const mercatorButton = mapContent(container).querySelector<HTMLButtonElement>(
      'button[aria-label="Show 2D Mercator map"]',
    )
    mercatorButton?.click()
    await nextTick()

    expect(mapContent(container).querySelector('.map-presentation__polar-note')).toBeNull()
  })

  it('dismisses the polar notice for the current map even after switching projections', async () => {
    const container = document.createElement('div')
    const map = createMap(container, validOptions)
    await map.ready
    await nextTick()

    const close = mapContent(container).querySelector<HTMLButtonElement>('button[aria-label="Dismiss polar areas notice"]')
    expect(close).not.toBeNull()
    close?.click()
    await nextTick()
    expect(mapContent(container).querySelector('.map-presentation__polar-note')).toBeNull()
    expect(mapContent(container).querySelector('.map-presentation--polar')).toBeNull()

    mapContent(container).querySelector<HTMLButtonElement>('button[aria-label="Show 2D Mercator map"]')?.click()
    await nextTick()
    mapContent(container).querySelector<HTMLButtonElement>('button[aria-label="Show 3D globe"]')?.click()
    await nextTick()
    expect(setProjectionControllers).toHaveBeenLastCalledWith('globe')
    expect(mapContent(container).querySelector('.map-presentation__polar-note')).toBeNull()
    map.dispose()
  })

  it('hides the projection control when the profile disables it', async () => {
    loadPresentationProfile.mockResolvedValueOnce({ ...singleProfile, projectionSwitcher: false })
    const container = document.createElement('div')
    const map = createMap(container, validOptions)

    await map.ready
    expect(mapContent(container).querySelector('[aria-label="Map projection"]')).toBeNull()
    expect(mapContent(container).querySelector('.map-presentation__polar-note')).not.toBeNull()
  })

  it('rejects readiness when disposed during configuration loading', async () => {
    loadPresentationProfile.mockReturnValueOnce(new Promise(() => {}))
    const container = document.createElement('div')
    const map = createMap(container, validOptions)

    map.dispose()
    await expect(map.ready).rejects.toThrow('Map was disposed before it became ready')
  })
})
