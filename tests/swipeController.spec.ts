import { beforeEach, describe, expect, it, vi } from 'vitest'

const { createViewportController, viewportInstances } = vi.hoisted(() => {
  type Camera = {
    center: [number, number]
    zoom: number
    bearing: number
    pitch: number
  }
  type Viewport = {
    options: {
      interactive: boolean
      callbacks: {
        onReady(): void
        onWarning(warning: { kind: string; message: string }): void
        onFatal(error: Error): void
        onCameraChange?(camera: Camera): void
      }
    }
    camera: Camera
    getCamera: () => Camera
    setCamera: ReturnType<typeof vi.fn>
    resize: ReturnType<typeof vi.fn>
    zoomIn: ReturnType<typeof vi.fn>
    zoomOut: ReturnType<typeof vi.fn>
    setProjection: ReturnType<typeof vi.fn>
    setLayers: ReturnType<typeof vi.fn>
    setEditVisuals: ReturnType<typeof vi.fn>
    refreshEditableData: ReturnType<typeof vi.fn>
    dispose: ReturnType<typeof vi.fn>
  }

  const viewportInstances: Viewport[] = []
  const createViewportController = vi.fn((options: Viewport['options'] & { layers: unknown[] }) => {
    const viewport: Viewport = {
      options,
      camera: { center: [20, 70], zoom: 6, bearing: 0, pitch: 0 },
      getCamera: () => viewport.camera,
      setCamera: vi.fn((camera: Camera) => {
        viewport.camera = camera
        options.callbacks.onCameraChange?.(camera)
      }),
      resize: vi.fn(),
      zoomIn: vi.fn(),
      zoomOut: vi.fn(),
      setProjection: vi.fn(),
      setLayers: vi.fn(),
      setEditVisuals: vi.fn(),
      refreshEditableData: vi.fn(),
      dispose: vi.fn(),
    }
    viewportInstances.push(viewport)
    return viewport
  })

  return { createViewportController, viewportInstances }
})

vi.mock('@/runtime/maplibre/viewportController', () => ({
  createViewportController,
}))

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

describe('swipe controller', () => {
  beforeEach(() => {
    viewportInstances.splice(0)
    createViewportController.mockClear()
  })

  it('uses an interactive primary and reports readiness from it alone', () => {
    const onReady = vi.fn()
    const onWarning = vi.fn()
    const onFatal = vi.fn()
    const controller = createSwipeController({
      primaryContainer: document.createElement('div'),
      secondaryContainer: document.createElement('div'),
      initialView: { center: [20, 70], zoom: 6, projection: 'globe' },
      interactionMode: 'cooperative',
      accessibleName: 'Swipe map',
      primaryLayers: layers,
      secondaryLayers: layers,
      callbacks: { onReady, onWarning, onFatal },
    })
    const primary = viewportInstances[0]
    const secondary = viewportInstances[1]
    if (!primary || !secondary) throw new Error('Expected two viewport instances')

    expect(createViewportController).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ interactive: true, layers }),
    )
    expect(createViewportController).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ interactive: true, layers }),
    )

    secondary.options.callbacks.onReady()
    expect(onReady).not.toHaveBeenCalled()
    primary.options.callbacks.onReady()
    primary.options.callbacks.onReady()
    expect(onReady).toHaveBeenCalledOnce()

    secondary.options.callbacks.onFatal(new Error('Secondary unavailable'))
    expect(onWarning).toHaveBeenCalledWith({ kind: 'map', message: 'Secondary unavailable' })
    expect(onFatal).not.toHaveBeenCalled()

    controller.dispose()
  })

  it('synchronizes primary camera changes and forwards controls and layer updates', () => {
    const controller = createSwipeController({
      primaryContainer: document.createElement('div'),
      secondaryContainer: document.createElement('div'),
      initialView: { center: [20, 70], zoom: 6, projection: 'globe' },
      interactionMode: 'direct',
      accessibleName: 'Swipe map',
      primaryLayers: layers,
      secondaryLayers: layers,
      callbacks: { onReady: vi.fn(), onWarning: vi.fn(), onFatal: vi.fn() },
    })
    const primary = viewportInstances[0]
    const secondary = viewportInstances[1]
    if (!primary || !secondary) throw new Error('Expected two viewport instances')

    const camera = { center: [4, -80] as [number, number], zoom: 7, bearing: 3, pitch: 0 }
    primary.options.callbacks.onCameraChange?.(camera)
    expect(secondary.setCamera).toHaveBeenCalledWith(camera)

    controller.resize()
    controller.zoomIn()
    controller.zoomOut()
    controller.setProjection('mercator')
    controller.setLayers(layers, [{ ...layers[0], id: 'secondary' }])

    expect(primary.resize).toHaveBeenCalledOnce()
    expect(secondary.resize).toHaveBeenCalledOnce()
    expect(primary.zoomIn).toHaveBeenCalledOnce()
    expect(primary.zoomOut).toHaveBeenCalledOnce()
    expect(primary.setProjection).toHaveBeenCalledWith('mercator')
    expect(secondary.setProjection).toHaveBeenCalledWith('mercator')
    expect(primary.setLayers).toHaveBeenCalledWith(layers)
    expect(secondary.setLayers).toHaveBeenCalledWith([{ ...layers[0], id: 'secondary' }])
    expect(secondary.setCamera).toHaveBeenCalled()

    controller.dispose()
    expect(primary.dispose).toHaveBeenCalledOnce()
    expect(secondary.dispose).toHaveBeenCalledOnce()
  })

  it('mirrors movement from the right without feeding it back into the active gesture', () => {
    const onCameraChange = vi.fn()
    const controller = createSwipeController({
      primaryContainer: document.createElement('div'),
      secondaryContainer: document.createElement('div'),
      initialView: { center: [20, 70], zoom: 6, projection: 'mercator' },
      interactionMode: 'direct',
      accessibleName: 'Map',
      primaryLayers: layers,
      secondaryLayers: layers,
      callbacks: { onReady: vi.fn(), onWarning: vi.fn(), onFatal: vi.fn(), onCameraChange },
    })
    const [primary, secondary] = viewportInstances
    if (!primary || !secondary) throw new Error('Expected two viewport instances')
    expect(onCameraChange).not.toHaveBeenCalled()
    secondary.setCamera.mockClear()

    const camera = { center: [14, 50] as [number, number], zoom: 7, bearing: 0, pitch: 0 }
    secondary.options.callbacks.onCameraChange?.(camera)

    expect(primary.setCamera).toHaveBeenCalledExactlyOnceWith(camera)
    expect(secondary.setCamera).not.toHaveBeenCalled()
    expect(onCameraChange).toHaveBeenCalledExactlyOnceWith(camera)
    controller.dispose()
  })

  it('attaches and detaches the secondary viewport lazily while syncing camera, projection, and editing visuals', () => {
    const controller = createSwipeController({
      primaryContainer: document.createElement('div'),
      initialView: { center: [10, 50], zoom: 4, projection: 'mercator' },
      interactionMode: 'direct',
      accessibleName: 'Map',
      primaryLayers: layers,
      callbacks: { onReady: vi.fn(), onWarning: vi.fn(), onFatal: vi.fn() },
    })

    expect(viewportInstances).toHaveLength(1)
    const primary = viewportInstances[0]!
    primary.camera = { center: [14.4, 50.1], zoom: 9, bearing: 0, pitch: 0 }
    controller.setProjection('globe')
    controller.setEditVisuals({
      position: [14.4, 50.1],
      draggable: true,
      shape: { kind: 'LineString', vertices: [[14, 50], [15, 51]], interactive: true },
    })

    controller.attachSecondary(document.createElement('div'), [{ ...layers[0]!, id: 'right-base' }], true)
    expect(viewportInstances).toHaveLength(2)
    const secondary = viewportInstances[1]!

    expect(createViewportController).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        interactive: true,
        initialView: { center: [14.4, 50.1], zoom: 9, projection: 'globe' },
      }),
    )
    expect(secondary.setCamera).toHaveBeenCalledWith(primary.camera)
    expect(secondary.setEditVisuals).toHaveBeenCalledWith(
      expect.objectContaining({
        draggable: false,
        shape: expect.objectContaining({ interactive: false }),
      }),
    )

    controller.refreshEditableData()
    expect(primary.refreshEditableData).toHaveBeenCalledOnce()
    expect(secondary.refreshEditableData).toHaveBeenCalledOnce()

    controller.detachSecondary()
    expect(secondary.dispose).toHaveBeenCalledOnce()

    controller.dispose()
    expect(primary.dispose).toHaveBeenCalledOnce()
  })
})
