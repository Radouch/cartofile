import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MapGeoJSONFeature } from 'maplibre-gl'

import {
  POLAR_NO_DATA_BOUNDARY_CASING_LAYER_ID,
  POLAR_NO_DATA_BOUNDARY_LAYER_ID,
  POLAR_NO_DATA_FILL_LAYER_ID,
} from '@/runtime/maplibre/polarNoDataMask'

const { FakeMap, mapInstances } = vi.hoisted(() => {
  type CameraInput = {
    center?: [number, number] | { lng: number; lat: number }
    zoom?: number
    bearing?: number
    pitch?: number
  }
  type MapOptions = {
    center: [number, number]
    zoom: number
    style: { projection?: { type?: 'mercator' | 'globe' } }
    interactive?: boolean
    cooperativeGestures?: boolean
    locale?: Record<string, string>
  }

  const mapInstances: FakeMap[] = []

  class FakeMap {
    readonly options: MapOptions
    center: [number, number]
    zoom: number
    bearing = 0
    pitch = 0
    projection: 'mercator' | 'globe'
    style: MapOptions['style']
    listeners = new globalThis.Map<string, Set<(...args: unknown[]) => void>>()
    touchZoomRotate = { disableRotation: vi.fn() }
    canvas = document.createElement('canvas')
    queryRenderedFeatures = vi.fn((): MapGeoJSONFeature[] => [])
    setStyle = vi.fn((style: MapOptions['style']) => {
      this.style = style
      this.projection = style.projection?.type ?? this.projection
      return this
    })
    setLayoutProperty = vi.fn()
    setPaintProperty = vi.fn()
    moveLayer = vi.fn()
    resize = vi.fn()
    zoomIn = vi.fn((options: { duration: number }) => {
      this.zoom += 1
      this.emit('move')
      return options
    })
    zoomOut = vi.fn((options: { duration: number }) => {
      this.zoom -= 1
      this.emit('move')
      return options
    })
    stop = vi.fn()
    remove = vi.fn()

    constructor(options: MapOptions) {
      this.options = options
      this.center = [...options.center]
      this.zoom = options.zoom
      this.style = options.style
      this.projection = options.style.projection?.type ?? 'mercator'
      mapInstances.push(this)
    }

    getCanvas() {
      return this.canvas
    }

    project([longitude, latitude]: [number, number]) {
      return { x: longitude, y: latitude }
    }

    unproject([x, y]: [number, number]) {
      return { lng: x, lat: y }
    }

    getCenter() {
      return { lng: this.center[0], lat: this.center[1] }
    }

    getZoom() {
      return this.zoom
    }

    getBearing() {
      return this.bearing
    }

    getPitch() {
      return this.pitch
    }

    getMaxZoom() {
      return 22
    }

    jumpTo(camera: CameraInput) {
      if (camera.zoom !== undefined) this.zoom = camera.zoom
      if (camera.center) {
        this.center = Array.isArray(camera.center)
          ? [...camera.center]
          : [camera.center.lng, camera.center.lat]
        if (this.projection === 'mercator' && this.zoom < 5 && Math.abs(this.center[1]) > 36) {
          this.center = [this.center[0], 0]
        }
      }
      if (camera.bearing !== undefined) this.bearing = camera.bearing
      if (camera.pitch !== undefined) this.pitch = camera.pitch
      this.emit('move')
      return this
    }

    setProjection({ type }: { type: 'mercator' | 'globe' }) {
      this.projection = type
      if (type === 'mercator' && this.zoom < 5 && Math.abs(this.center[1]) > 36) {
        this.center = [this.center[0], 0]
      }
      this.emit('move')
      return this
    }

    on(type: string, listener: (...args: unknown[]) => void) {
      const listeners = this.listeners.get(type) ?? new Set()
      listeners.add(listener)
      this.listeners.set(type, listeners)
      return this
    }

    once(type: string, listener: (...args: unknown[]) => void) {
      this.on(type, listener)
      return this
    }

    off(type: string, listener: (...args: unknown[]) => void) {
      this.listeners.get(type)?.delete(listener)
      return this
    }

    emit(type: string, event?: unknown) {
      for (const listener of this.listeners.get(type) ?? []) listener(event)
    }
  }

  return { FakeMap, mapInstances }
})

vi.mock('maplibre-gl', () => ({ Map: FakeMap }))

import { createViewportController, isSvgUrl } from '@/runtime/maplibre/viewportController'

const layers = [
  {
    id: 'base',
    title: 'Base',
    role: 'base' as const,
    type: 'raster-xyz' as const,
    tiles: ['https://example.test/{z}/{x}/{y}.png'],
    attribution: 'Example',
  },
]

const featureLayer = {
  id: 'features',
  title: 'Features',
  localizedTitle: { en: 'Features' },
  source: {
    id: 'sample',
    type: 'geojson' as const,
    data: 'https://example.test/features.geojson',
    attribution: 'Example features',
  },
  styles: [
    {
      id: 'point',
      geometry: 'Point' as const,
      style: { type: 'circle' as const, color: '#d24b32', radius: 8 },
    },
    {
      id: 'route',
      geometry: 'LineString' as const,
      style: { type: 'line' as const, color: '#216869', width: 3 },
    },
    {
      id: 'area',
      geometry: 'Polygon' as const,
      style: { type: 'fill' as const, color: '#5d8c83' },
    },
  ],
  legend: [],
  popup: {
    id: 'details',
    title: { field: 'properties.title', format: 'text' as const },
    labels: {},
    nodes: [],
  },
}

function createRenderedFeature(
  geometryType: 'Point' | 'LineString' | 'Polygon',
  featureId: string,
  styleLayerId: string,
): MapGeoJSONFeature {
  return {
    type: 'Feature',
    id: featureId,
    properties: { title: featureId },
    geometry: { type: geometryType, coordinates: [] },
    layer: { id: styleLayerId },
    source: 'feature-source-sample',
    state: {},
  } as unknown as MapGeoJSONFeature
}

describe('isSvgUrl', () => {
  it.each([
    ['/assets/feature-symbols/ship.svg', true],
    ['../../assets/ship.SVG?v=2#icon', true],
    ['data:image/svg+xml;base64,PHN2Zz4=', true],
    ['data:image/svg+xml,%3Csvg%3E', true],
    ['/assets/feature-symbols/ship.png', false],
    ['/assets/svg/ship.png', false],
    ['data:image/png;base64,iVBORw0=', false],
  ])('recognizes %s as SVG: %s', (url, expected) => {
    expect(isSvgUrl(url)).toBe(expected)
  })
})

describe('viewport controller', () => {
  beforeEach(() => mapInstances.splice(0))

  it('reports readiness from its own load and configures accessibility', () => {
    const onReady = vi.fn()
    const onWarning = vi.fn()
    createViewportController({
      container: document.createElement('div'),
      initialView: { center: [12, 49], zoom: 8, projection: 'mercator' },
      interactionMode: 'cooperative',
      accessibleName: 'Configured map',
      locale: {
        'CooperativeGesturesHandler.WindowsHelpText': 'Použijte Ctrl',
        'CooperativeGesturesHandler.MacHelpText': 'Použijte Command',
        'CooperativeGesturesHandler.MobileHelpText': 'Použijte dva prsty',
      },
      layers,
      interactive: true,
      callbacks: { onReady, onWarning, onFatal: vi.fn() },
    })
    const map = mapInstances[0]
    if (!map) throw new Error('Expected a MapLibre instance')

    expect(onReady).not.toHaveBeenCalled()
    expect(map.options.interactive).toBe(true)
    expect(map.options.cooperativeGestures).toBe(true)
    expect(map.options.locale).toEqual({
      'CooperativeGesturesHandler.WindowsHelpText': 'Použijte Ctrl',
      'CooperativeGesturesHandler.MacHelpText': 'Použijte Command',
      'CooperativeGesturesHandler.MobileHelpText': 'Použijte dva prsty',
    })
    expect(map.canvas.getAttribute('aria-label')).toBe('Configured map')

    map.emit('render')
    map.emit('load')
    map.emit('load')
    expect(onReady).toHaveBeenCalledOnce()

    map.emit('error', { error: new Error('Tile unavailable'), sourceId: 'basemap' } as never)
    expect(onWarning).toHaveBeenCalledWith({ kind: 'tiles', message: 'Tile unavailable' })

    map.emit('error', { error: new Error('Style failed') } as never)
    expect(onWarning).toHaveBeenLastCalledWith({ kind: 'map', message: 'Style failed' })
  })

  it('replaces style layers without changing the current camera', () => {
    const controller = createViewportController({
      container: document.createElement('div'),
      initialView: { center: [12, 49], zoom: 8, projection: 'mercator' },
      interactionMode: 'direct',
      accessibleName: 'Configured map',
      initialLayers: layers,
      interactive: false,
      callbacks: { onReady: vi.fn(), onWarning: vi.fn(), onFatal: vi.fn() },
    })
    const map = mapInstances[0]
    if (!map) throw new Error('Expected a MapLibre instance')

    map.jumpTo({ center: [20, 70], zoom: 6, bearing: 12, pitch: 0 })
    controller.setLayers([{ ...layers[0], id: 'replacement' }])

    expect(map.setStyle).toHaveBeenCalledOnce()
    expect(map.getCenter()).toEqual({ lng: 20, lat: 70 })
    expect(map.getZoom()).toBe(6)
    expect(map.getBearing()).toBe(12)
    expect(map.canvas.getAttribute('aria-hidden')).toBe('true')
  })

  it('updates opacity and order incrementally when the layer set is unchanged', () => {
    const overlay = {
      id: 'overlay',
      title: 'Overlay',
      role: 'overlay' as const,
      type: 'raster-wms' as const,
      tiles: ['https://example.test/wms?bbox={bbox-epsg-3857}'],
      attribution: 'Example WMS',
    }
    const secondOverlay = {
      id: 'second-overlay',
      title: 'Second overlay',
      role: 'overlay' as const,
      type: 'raster-wmts' as const,
      tiles: ['https://example.test/wmts/{z}/{y}/{x}.jpg'],
      attribution: 'Example WMTS',
    }
    const controller = createViewportController({
      container: document.createElement('div'),
      initialView: { center: [12, 49], zoom: 8, projection: 'mercator' },
      interactionMode: 'direct',
      accessibleName: 'Configured map',
      layers: { layers: [...layers, overlay, secondOverlay] },
      interactive: true,
      callbacks: { onReady: vi.fn(), onWarning: vi.fn(), onFatal: vi.fn() },
    })
    const map = mapInstances[0]
    if (!map) throw new Error('Expected a MapLibre instance')

    controller.setComposition({
      layers: [layers[0]!, secondOverlay, overlay],
      effectiveOpacityByLayerId: { base: 1, 'second-overlay': 1, overlay: 0.35 },
    })

    expect(map.setStyle).not.toHaveBeenCalled()
    expect(map.setPaintProperty).toHaveBeenCalledWith('overlay', 'raster-opacity', 0.35)
    expect(map.moveLayer).toHaveBeenNthCalledWith(1, 'overlay', POLAR_NO_DATA_FILL_LAYER_ID)
    expect(map.moveLayer).toHaveBeenCalled()
  })

  it('preserves the high-latitude Mercator camera behavior', () => {
    const controller = createViewportController({
      container: document.createElement('div'),
      initialView: { center: [0, 0], zoom: 0, projection: 'globe' },
      interactionMode: 'direct',
      accessibleName: 'Configured map',
      layers,
      interactive: true,
      callbacks: { onReady: vi.fn(), onWarning: vi.fn(), onFatal: vi.fn() },
    })
    const map = mapInstances[0]
    if (!map) throw new Error('Expected a MapLibre instance')

    map.jumpTo({ center: [0, -84], zoom: 0 })
    controller.setProjection('mercator')

    expect(map.getCenter()).toEqual({ lng: 0, lat: -84 })
    expect(map.getZoom()).toBeGreaterThanOrEqual(5)
    expect(map.setLayoutProperty).toHaveBeenNthCalledWith(
      1,
      POLAR_NO_DATA_FILL_LAYER_ID,
      'visibility',
      'none',
    )
    expect(map.setLayoutProperty).toHaveBeenNthCalledWith(
      2,
      POLAR_NO_DATA_BOUNDARY_CASING_LAYER_ID,
      'visibility',
      'none',
    )
    expect(map.setLayoutProperty).toHaveBeenNthCalledWith(
      3,
      POLAR_NO_DATA_BOUNDARY_LAYER_ID,
      'visibility',
      'none',
    )
  })

  it('uses zero-duration zooming when reduced motion is requested', () => {
    vi.mocked(window.matchMedia).mockReturnValue({ matches: true } as MediaQueryList)
    const controller = createViewportController({
      container: document.createElement('div'),
      initialView: { center: [0, 0], zoom: 1, projection: 'mercator' },
      interactionMode: 'direct',
      accessibleName: 'Configured map',
      layers,
      interactive: true,
      callbacks: { onReady: vi.fn(), onWarning: vi.fn(), onFatal: vi.fn() },
    })
    const map = mapInstances[0]
    if (!map) throw new Error('Expected a MapLibre instance')

    controller.zoomIn()
    controller.zoomOut()

    expect(map.zoomIn).toHaveBeenCalledWith({ duration: 0 })
    expect(map.zoomOut).toHaveBeenCalledWith({ duration: 0 })
  })

  it('queries a tolerant hit box and prioritizes points over lines and polygons', () => {
    const onFeatureSelect = vi.fn()
    const controller = createViewportController({
      container: document.createElement('div'),
      initialView: { center: [12, 49], zoom: 8, projection: 'mercator' },
      interactionMode: 'direct',
      accessibleName: 'Configured map',
      layers: { layers, features: [featureLayer] },
      interactive: true,
      featureInteractive: true,
      callbacks: { onReady: vi.fn(), onWarning: vi.fn(), onFatal: vi.fn(), onFeatureSelect },
    })
    const map = mapInstances[0]
    if (!map) throw new Error('Expected a MapLibre instance')

    const area = createRenderedFeature('Polygon', 'area-1', 'feature-layer-features-area')
    const route = createRenderedFeature('LineString', 'route-1', 'feature-layer-features-route')
    const point = createRenderedFeature('Point', 'point-1', 'feature-layer-features-point')
    map.queryRenderedFeatures.mockReturnValue([area, route, point])

    map.emit('click', { point: { x: 100, y: 50 }, lngLat: { lng: 12, lat: 49 } })

    expect(map.queryRenderedFeatures).toHaveBeenCalledWith(
      [
        [92, 42],
        [108, 58],
      ],
      {
        layers: [
          'feature-layer-features-point',
          'feature-layer-features-route',
          'feature-layer-features-area',
        ],
      },
    )
    expect(onFeatureSelect).toHaveBeenCalledWith(
      expect.objectContaining({ layerId: 'features', featureId: 'point-1' }),
      { x: 12, y: 49 },
    )

    controller.dispose()
  })

  it('prioritizes lines over polygons and preserves same-geometry order', () => {
    const onFeatureSelect = vi.fn()
    const controller = createViewportController({
      container: document.createElement('div'),
      initialView: { center: [12, 49], zoom: 8, projection: 'mercator' },
      interactionMode: 'direct',
      accessibleName: 'Configured map',
      layers: { layers, features: [featureLayer] },
      interactive: true,
      featureInteractive: true,
      callbacks: { onReady: vi.fn(), onWarning: vi.fn(), onFatal: vi.fn(), onFeatureSelect },
    })
    const map = mapInstances[0]
    if (!map) throw new Error('Expected a MapLibre instance')

    const area = createRenderedFeature('Polygon', 'area-1', 'feature-layer-features-area')
    const route = createRenderedFeature('LineString', 'route-1', 'feature-layer-features-route')
    const secondRoute = createRenderedFeature('LineString', 'route-2', 'feature-layer-features-route')
    map.queryRenderedFeatures.mockReturnValue([area, route, secondRoute])

    map.emit('click', { point: { x: 100, y: 50 }, lngLat: { lng: 12, lat: 49 } })

    expect(onFeatureSelect).toHaveBeenCalledWith(
      expect.objectContaining({ layerId: 'features', featureId: 'route-1' }),
      { x: 12, y: 49 },
    )

    controller.dispose()
  })

  it('uses the same tolerant query for a non-interactive feature pane', () => {
    const onFeatureSelect = vi.fn()
    const controller = createViewportController({
      container: document.createElement('div'),
      initialView: { center: [12, 49], zoom: 8, projection: 'mercator' },
      interactionMode: 'direct',
      accessibleName: 'Configured map',
      layers: { layers, features: [featureLayer] },
      interactive: false,
      featureInteractive: true,
      callbacks: { onReady: vi.fn(), onWarning: vi.fn(), onFatal: vi.fn(), onFeatureSelect },
    })
    const map = mapInstances[0]
    if (!map) throw new Error('Expected a MapLibre instance')

    vi.spyOn(map.canvas, 'getBoundingClientRect').mockReturnValue({
      x: 10,
      y: 20,
      top: 20,
      right: 610,
      bottom: 420,
      left: 10,
      width: 600,
      height: 400,
      toJSON: () => ({}),
    })
    const route = createRenderedFeature('LineString', 'route-1', 'feature-layer-features-route')
    map.queryRenderedFeatures.mockReturnValue([route])

    map.canvas.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 110, clientY: 70 }))

    expect(map.queryRenderedFeatures).toHaveBeenCalledWith(
      [
        [92, 42],
        [108, 58],
      ],
      expect.objectContaining({
        layers: [
          'feature-layer-features-point',
          'feature-layer-features-route',
          'feature-layer-features-area',
        ],
      }),
    )
    expect(onFeatureSelect).toHaveBeenCalledWith(
      expect.objectContaining({ layerId: 'features', featureId: 'route-1' }),
      { x: 100, y: 50 },
    )

    controller.dispose()
  })

  it('selects a polygon when no higher-priority geometry is in the hit box', () => {
    const onFeatureSelect = vi.fn()
    const controller = createViewportController({
      container: document.createElement('div'),
      initialView: { center: [12, 49], zoom: 8, projection: 'mercator' },
      interactionMode: 'direct',
      accessibleName: 'Configured map',
      layers: { layers, features: [featureLayer] },
      interactive: true,
      featureInteractive: true,
      callbacks: { onReady: vi.fn(), onWarning: vi.fn(), onFatal: vi.fn(), onFeatureSelect },
    })
    const map = mapInstances[0]
    if (!map) throw new Error('Expected a MapLibre instance')

    const area = createRenderedFeature('Polygon', 'area-1', 'feature-layer-features-area')
    map.queryRenderedFeatures.mockReturnValue([area])

    map.emit('click', { point: { x: 100, y: 50 }, lngLat: { lng: 12, lat: 49 } })

    expect(onFeatureSelect).toHaveBeenCalledWith(
      expect.objectContaining({ layerId: 'features', featureId: 'area-1' }),
      { x: 12, y: 49 },
    )

    controller.dispose()
  })

  it('uses the configured click tolerance for the hit box', () => {
    const controller = createViewportController({
      container: document.createElement('div'),
      initialView: { center: [12, 49], zoom: 8, projection: 'mercator' },
      interactionMode: 'direct',
      accessibleName: 'Configured map',
      layers: { layers, features: [featureLayer] },
      interactive: true,
      featureInteractive: true,
      clickTolerance: 15,
      callbacks: { onReady: vi.fn(), onWarning: vi.fn(), onFatal: vi.fn(), onFeatureSelect: vi.fn() },
    })
    const map = mapInstances[0]
    if (!map) throw new Error('Expected a MapLibre instance')

    map.emit('click', { point: { x: 100, y: 50 }, lngLat: { lng: 12, lat: 49 } })

    expect(map.queryRenderedFeatures).toHaveBeenCalledWith([[85, 35], [115, 65]], expect.anything())

    controller.dispose()
  })

  it('offers every feature near a click, points first, each feature once', () => {
    const onFeatureSelect = vi.fn()
    const onFeatureChoices = vi.fn()
    const controller = createViewportController({
      container: document.createElement('div'),
      initialView: { center: [12, 49], zoom: 8, projection: 'mercator' },
      interactionMode: 'direct',
      accessibleName: 'Configured map',
      layers: { layers, features: [featureLayer] },
      interactive: true,
      featureInteractive: true,
      callbacks: { onReady: vi.fn(), onWarning: vi.fn(), onFatal: vi.fn(), onFeatureSelect, onFeatureChoices },
    })
    const map = mapInstances[0]
    if (!map) throw new Error('Expected a MapLibre instance')

    const area = createRenderedFeature('Polygon', 'area-1', 'feature-layer-features-area')
    const areaFromAnotherTile = createRenderedFeature('Polygon', 'area-1', 'feature-layer-features-area')
    const route = createRenderedFeature('LineString', 'route-1', 'feature-layer-features-route')
    const point = createRenderedFeature('Point', 'point-1', 'feature-layer-features-point')
    const secondPoint = createRenderedFeature('Point', 'point-2', 'feature-layer-features-point')
    const routeFromAnotherTile = createRenderedFeature('LineString', 'route-1', 'feature-layer-features-route')
    map.queryRenderedFeatures.mockReturnValue([area, route, point, areaFromAnotherTile, secondPoint, routeFromAnotherTile])

    map.emit('click', { point: { x: 100, y: 50 }, lngLat: { lng: 12, lat: 49 } })

    expect(onFeatureSelect).not.toHaveBeenCalled()
    expect(onFeatureChoices).toHaveBeenCalledOnce()
    const [choices, position] = onFeatureChoices.mock.calls[0]!
    expect(choices.map((choice: { featureId: string }) => choice.featureId))
      .toEqual(['point-1', 'point-2', 'route-1', 'area-1'])
    expect(choices[0]).toEqual(expect.objectContaining({ layerId: 'features', anchor: [12, 49] }))
    expect(position).toEqual({ x: 12, y: 49 })

    controller.dispose()
  })

  it('tells apart features that share an id but not their properties', () => {
    const onFeatureChoices = vi.fn()
    const controller = createViewportController({
      container: document.createElement('div'),
      initialView: { center: [12, 49], zoom: 8, projection: 'mercator' },
      interactionMode: 'direct',
      accessibleName: 'Configured map',
      layers: { layers, features: [featureLayer] },
      interactive: true,
      featureInteractive: true,
      callbacks: { onReady: vi.fn(), onWarning: vi.fn(), onFatal: vi.fn(), onFeatureChoices },
    })
    const map = mapInstances[0]
    if (!map) throw new Error('Expected a MapLibre instance')

    // A plain GeoJSON source with string ids reports id 0 for every feature.
    const first = { ...createRenderedFeature('Point', 'first', 'feature-layer-features-point'), id: 0 }
    const second = { ...createRenderedFeature('Point', 'second', 'feature-layer-features-point'), id: 0 }
    map.queryRenderedFeatures.mockReturnValue([first, second] as MapGeoJSONFeature[])

    map.emit('click', { point: { x: 100, y: 50 }, lngLat: { lng: 12, lat: 49 } })

    expect(onFeatureChoices.mock.calls[0]![0].map((choice: { properties: { title: string } }) => choice.properties.title))
      .toEqual(['first', 'second'])

    controller.dispose()
  })

  it('selects directly when the features near a click are all the same one', () => {
    const onFeatureSelect = vi.fn()
    const onFeatureChoices = vi.fn()
    const controller = createViewportController({
      container: document.createElement('div'),
      initialView: { center: [12, 49], zoom: 8, projection: 'mercator' },
      interactionMode: 'direct',
      accessibleName: 'Configured map',
      layers: { layers, features: [featureLayer] },
      interactive: true,
      featureInteractive: true,
      callbacks: { onReady: vi.fn(), onWarning: vi.fn(), onFatal: vi.fn(), onFeatureSelect, onFeatureChoices },
    })
    const map = mapInstances[0]
    if (!map) throw new Error('Expected a MapLibre instance')

    const area = createRenderedFeature('Polygon', 'area-1', 'feature-layer-features-area')
    const areaFromAnotherTile = createRenderedFeature('Polygon', 'area-1', 'feature-layer-features-area')
    map.queryRenderedFeatures.mockReturnValue([area, areaFromAnotherTile])

    map.emit('click', { point: { x: 100, y: 50 }, lngLat: { lng: 12, lat: 49 } })

    expect(onFeatureChoices).not.toHaveBeenCalled()
    expect(onFeatureSelect).toHaveBeenCalledWith(
      expect.objectContaining({ layerId: 'features', featureId: 'area-1' }),
      { x: 12, y: 49 },
    )

    controller.dispose()
  })

  it('clears the selection when the tolerant hit box is empty', () => {
    const onFeatureClear = vi.fn()
    const controller = createViewportController({
      container: document.createElement('div'),
      initialView: { center: [12, 49], zoom: 8, projection: 'mercator' },
      interactionMode: 'direct',
      accessibleName: 'Configured map',
      layers: { layers, features: [featureLayer] },
      interactive: true,
      featureInteractive: true,
      callbacks: { onReady: vi.fn(), onWarning: vi.fn(), onFatal: vi.fn(), onFeatureClear },
    })
    const map = mapInstances[0]
    if (!map) throw new Error('Expected a MapLibre instance')

    map.queryRenderedFeatures.mockReturnValue([])
    map.emit('click', { point: { x: 100, y: 50 }, lngLat: { lng: 12, lat: 49 } })

    expect(onFeatureClear).toHaveBeenCalledOnce()

    controller.dispose()
  })

  it('anchors a clicked feature to its exact place in the source and reports its text id', async () => {
    const onFeatureSelect = vi.fn()
    const onFeatureResolve = vi.fn()
    const onFeaturePosition = vi.fn()
    const controller = createViewportController({
      container: document.createElement('div'),
      initialView: { center: [12, 49], zoom: 2, projection: 'mercator' },
      interactionMode: 'direct',
      accessibleName: 'Configured map',
      layers: { layers, features: [featureLayer] },
      interactive: true,
      featureInteractive: true,
      callbacks: { onReady: vi.fn(), onWarning: vi.fn(), onFatal: vi.fn(), onFeatureSelect, onFeatureResolve, onFeaturePosition },
    })
    const map = mapInstances[0]
    if (!map) throw new Error('Expected a MapLibre instance')
    const source = {
      type: 'geojson',
      setData: vi.fn(async () => {}),
      getData: async () => ({
        type: 'FeatureCollection',
        features: [{ type: 'Feature', id: 'camp-1', properties: { title: '0' }, geometry: { type: 'Point', coordinates: [11.9365, 49.1435] } }],
      }),
    }
    const easeTo = vi.fn()
    Object.assign(map, { getSource: () => source, getLayer: () => undefined, getImage: () => undefined, easeTo })
    const rendered = createRenderedFeature('Point', '0', 'feature-features-point')
    rendered.geometry = { type: 'Point', coordinates: [11.93, 49.14] }
    rendered.layer = { id: map.style && (map.style as unknown as { layers: { id: string }[] }).layers.find(({ id }) => id.includes('point'))!.id } as never
    map.queryRenderedFeatures.mockReturnValue([rendered])

    map.emit('click', { point: { x: 100, y: 50 }, lngLat: { lng: 12, lat: 49 } })
    const selection = onFeatureSelect.mock.calls[0]![0]
    expect(selection).toMatchObject({ anchor: [11.93, 49.14] })
    expect(selection.linkId).toBeUndefined()

    controller.setSelectionHighlight(selection)
    await vi.waitFor(() => expect(onFeatureResolve).toHaveBeenCalledOnce())
    const resolved = onFeatureResolve.mock.calls[0]![1]
    expect(onFeatureResolve.mock.calls[0]![0]).toBe(selection)
    expect(resolved).toMatchObject({ linkId: 'camp-1', anchor: [11.9365, 49.1435], fromSource: true })

    controller.setSelectionHighlight(resolved)
    controller.zoomToFeature(resolved)
    expect(easeTo).toHaveBeenCalledWith(expect.objectContaining({ center: [11.9365, 49.1435] }))
    map.emit('move')
    expect(onFeaturePosition).toHaveBeenLastCalledWith({ x: 11.9365, y: 49.1435 })
    // A selection that already came from the source is not looked up again.
    await Promise.resolve()
    expect(onFeatureResolve).toHaveBeenCalledOnce()
    controller.dispose()
  })
})
