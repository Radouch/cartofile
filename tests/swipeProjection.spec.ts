import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  POLAR_NO_DATA_BOUNDARY_CASING_LAYER_ID,
  POLAR_NO_DATA_BOUNDARY_LAYER_ID,
  POLAR_NO_DATA_FILL_LAYER_ID,
} from '@/runtime/maplibre/polarNoDataMask'

const { FakeMap, mapInstances } = vi.hoisted(() => {
  type Camera = {
    center?: [number, number] | { lng: number; lat: number }
    zoom?: number
    bearing?: number
    pitch?: number
  }
  type MapOptions = {
    center: [number, number]
    zoom: number
    bearing: number
    pitch: number
    style: { projection?: { type?: 'mercator' | 'globe' } }
  }

  const mapInstances: FakeMap[] = []

  class FakeMap {
    center: [number, number]
    zoom: number
    bearing: number
    pitch: number
    projection: 'mercator' | 'globe'
    listeners = new globalThis.Map<string, Set<() => void>>()
    touchZoomRotate = { disableRotation: vi.fn() }
    canvas = document.createElement('canvas')

    constructor(options: MapOptions) {
      this.center = [...options.center]
      this.zoom = options.zoom
      this.bearing = options.bearing
      this.pitch = options.pitch
      this.projection = options.style.projection?.type ?? 'mercator'
      mapInstances.push(this)
    }

    getCanvas() {
      return this.canvas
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

    jumpTo(camera: Camera) {
      if (camera.zoom !== undefined) this.zoom = camera.zoom
      if (camera.center) {
        const requestedCenter: [number, number] = Array.isArray(camera.center)
          ? [...camera.center]
          : [camera.center.lng, camera.center.lat]
        this.center =
          this.projection === 'mercator' && this.zoom < 5 && Math.abs(requestedCenter[1]) > 36
            ? [requestedCenter[0], 0]
            : requestedCenter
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

    setLayoutProperty = vi.fn()

    on(type: string, listener: () => void) {
      const listeners = this.listeners.get(type) ?? new Set()
      listeners.add(listener)
      this.listeners.set(type, listeners)
      return this
    }

    once(type: string, listener: () => void) {
      if (type === 'load') listener()
      return this
    }

    off(type: string, listener: () => void) {
      this.listeners.get(type)?.delete(listener)
      return this
    }

    emit(type: string) {
      for (const listener of this.listeners.get(type) ?? []) listener()
    }

    stop = vi.fn()
    resize = vi.fn()
    zoomIn = vi.fn()
    zoomOut = vi.fn()
    remove = vi.fn()
  }

  return { FakeMap, mapInstances }
})

vi.mock('maplibre-gl', () => ({ Map: FakeMap }))

import { createSwipeController } from '@/runtime/maplibre/swipeController'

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

describe('comparison controller projection switching', () => {
  beforeEach(() => mapInstances.splice(0))

  it('carries the current geographic center across projections', () => {
    const controller = createSwipeController({
      primaryContainer: document.createElement('div'),
      secondaryContainer: document.createElement('div'),
      initialView: {
        center: [20, 70],
        zoom: 6,
        projection: 'mercator',
      },
      interactionMode: 'direct',
      accessibleName: 'Test map',
      primaryLayers: layers,
      secondaryLayers: layers,
      callbacks: {
        onReady: vi.fn(),
        onWarning: vi.fn(),
        onFatal: vi.fn(),
      },
    })
    const [primary, secondary] = mapInstances
    if (!primary || !secondary) throw new Error('Expected two MapLibre instances')

    controller.setProjection('globe')
    expect(primary.getCenter()).toEqual({ lng: 20, lat: 70 })
    expect(primary.setLayoutProperty).toHaveBeenCalledWith(
      POLAR_NO_DATA_FILL_LAYER_ID,
      'visibility',
      'visible',
    )
    expect(primary.setLayoutProperty).toHaveBeenCalledWith(
      POLAR_NO_DATA_BOUNDARY_CASING_LAYER_ID,
      'visibility',
      'visible',
    )
    expect(primary.setLayoutProperty).toHaveBeenCalledWith(
      POLAR_NO_DATA_BOUNDARY_LAYER_ID,
      'visibility',
      'visible',
    )
    expect(secondary.setLayoutProperty).toHaveBeenCalledWith(
      POLAR_NO_DATA_FILL_LAYER_ID,
      'visibility',
      'visible',
    )

    primary.jumpTo({ center: [20, -80], zoom: 0 })
    controller.setProjection('mercator')

    expect(primary.getCenter()).toEqual({ lng: 20, lat: -80 })
    expect(primary.getZoom()).toBeGreaterThanOrEqual(5)
    expect(secondary.getCenter()).toEqual(primary.getCenter())
    expect(secondary.getZoom()).toBe(primary.getZoom())

    controller.setProjection('globe')
    expect(primary.getCenter()).toEqual({ lng: 20, lat: -80 })
    expect(secondary.getCenter()).toEqual(primary.getCenter())
    expect(secondary.getZoom()).toBe(primary.getZoom())
  })

  it('enters Mercator at a zoom that permits movement away from the equator', () => {
    const controller = createSwipeController({
      primaryContainer: document.createElement('div'),
      secondaryContainer: document.createElement('div'),
      initialView: {
        center: [0, 0],
        zoom: 0,
        projection: 'globe',
      },
      interactionMode: 'direct',
      accessibleName: 'Test map',
      primaryLayers: layers,
      secondaryLayers: layers,
      callbacks: {
        onReady: vi.fn(),
        onWarning: vi.fn(),
        onFatal: vi.fn(),
      },
    })
    const [primary, secondary] = mapInstances
    if (!primary || !secondary) throw new Error('Expected two MapLibre instances')

    controller.setProjection('mercator')
    expect(primary.getZoom()).toBeGreaterThanOrEqual(5)

    primary.jumpTo({ center: [0, -84] })
    expect(primary.getCenter()).toEqual({ lng: 0, lat: -84 })
    expect(secondary.getCenter()).toEqual(primary.getCenter())
  })
})
