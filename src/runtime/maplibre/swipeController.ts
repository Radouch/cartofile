import type { Coordinates, RenderedEditableCollection } from '../editing/featureData'
import type { Bounds } from '../editing/geometry'
import type {
  FeatureScreenPositionV1,
  FeatureSelectionV1,
  InitialView,
  MapProjection,
} from '../types'
import {
  createViewportController,
  type EditVisuals,
  type MapWarning,
  type ViewportCamera,
  type ViewportController,
  type ViewportControllerCallbacks,
} from './viewportController'
import type { RenderedComposition } from './createConfiguredStyle'

export interface SwipeControllerCallbacks {
  onReady(): void
  onWarning(warning: MapWarning): void
  onFatal(error: Error): void
  onCameraChange?(camera: ViewportCamera): void
  onFeatureSelect?(
    pane: 'left' | 'right',
    selection: FeatureSelectionV1,
    position: FeatureScreenPositionV1,
  ): void
  onFeatureChoices?(
    pane: 'left' | 'right',
    selections: readonly FeatureSelectionV1[],
    position: FeatureScreenPositionV1,
  ): void
  onFeatureClear?(): void
  onFeaturePosition?(pane: 'left' | 'right', position: FeatureScreenPositionV1): void
  onMapPoint?(coordinates: Coordinates): boolean
  onEditMove?(coordinates: Coordinates): void
  onShapeChange?(vertices: Coordinates[], final: boolean): void
}

export interface CreateSwipeControllerOptions {
  primaryContainer: HTMLElement
  secondaryContainer?: HTMLElement
  initialView: InitialView
  interactionMode: 'direct' | 'cooperative'
  accessibleName: string
  locale?: Readonly<Record<string, string>>
  primaryLayers: RenderedComposition
  secondaryLayers?: RenderedComposition
  primaryFeatureInteractive?: boolean
  secondaryFeatureInteractive?: boolean
  /** How many pixels around a click or tap count as hitting a feature. */
  clickTolerance?: number
  getEditableData?(sourceId: string): RenderedEditableCollection | undefined
  callbacks: SwipeControllerCallbacks
}

export interface SwipeController {
  resize(): void
  zoomIn(): void
  zoomOut(): void
  setProjection(projection: MapProjection): void
  setLayers(primary?: RenderedComposition, secondary?: RenderedComposition): void
  setComposition(primary?: RenderedComposition, secondary?: RenderedComposition): void
  attachSecondary(
    container: HTMLElement,
    layers: RenderedComposition,
    featureInteractive?: boolean,
  ): void
  detachSecondary(): void
  zoomToFeature(pane: 'left' | 'right', selection: FeatureSelectionV1, select?: boolean): void
  setHighlight(pane: 'left' | 'right', geometry?: unknown): void
  refreshEditableData(): void
  setEditVisuals(visuals?: EditVisuals): void
  setPlacing(placing: boolean): void
  setPadding(padding: {
    readonly top?: number
    readonly right?: number
    readonly bottom?: number
    readonly left?: number
  }): void
  showPoint(coordinates: Coordinates, center?: boolean, instant?: boolean): void
  showBounds(bounds: Bounds, fit?: boolean): void
  getCenter(): Coordinates | undefined
  project(coordinates: Coordinates): FeatureScreenPositionV1 | undefined
  offsetPoint(coordinates: Coordinates, dx: number, dy: number): Coordinates | undefined
  dispose(): void
}

export function createSwipeController({
  primaryContainer,
  secondaryContainer,
  initialView,
  interactionMode,
  accessibleName,
  locale,
  primaryLayers,
  secondaryLayers,
  primaryFeatureInteractive = false,
  secondaryFeatureInteractive = false,
  clickTolerance,
  getEditableData,
  callbacks,
}: CreateSwipeControllerOptions): SwipeController {
  let synchronizationSuspended = false
  let disposed = false
  let readyReported = false
  let currentProjection: MapProjection = initialView.projection
  let lastEditVisuals: EditVisuals | undefined
  let primary: ViewportController | undefined
  let secondary: ViewportController | undefined
  let attachedSecondaryContainer: HTMLElement | undefined

  const synchronizeCamera = (camera = primary?.getCamera()) => {
    if (disposed || synchronizationSuspended) return
    if (camera) secondary?.setCamera(camera)
  }

  const reportPrimaryReady = () => {
    if (readyReported) return
    readyReported = true
    callbacks.onReady()
  }

  const primaryCallbacks: ViewportControllerCallbacks = {
    onReady: reportPrimaryReady,
    onWarning: callbacks.onWarning,
    onFatal: callbacks.onFatal,
    onCameraChange(camera) {
      synchronizeCamera(camera)
      callbacks.onCameraChange?.(camera)
    },
    onFeatureSelect(selection, position) {
      callbacks.onFeatureSelect?.('left', selection, position)
    },
    ...(callbacks.onFeatureChoices
      ? {
          onFeatureChoices(
            selections: readonly FeatureSelectionV1[],
            position: FeatureScreenPositionV1,
          ) {
            callbacks.onFeatureChoices?.('left', selections, position)
          },
        }
      : {}),
    onFeatureClear: callbacks.onFeatureClear,
    onFeaturePosition(position) {
      callbacks.onFeaturePosition?.('left', position)
    },
    ...(callbacks.onMapPoint ? { onMapPoint: callbacks.onMapPoint } : {}),
    ...(callbacks.onEditMove ? { onEditMove: callbacks.onEditMove } : {}),
    ...(callbacks.onShapeChange ? { onShapeChange: callbacks.onShapeChange } : {}),
  }

  const secondaryCallbacks: ViewportControllerCallbacks = {
    onReady() {},
    onWarning: callbacks.onWarning,
    onFatal(error) {
      callbacks.onWarning({ kind: 'map', message: error.message })
    },
    onFeatureSelect(selection, position) {
      callbacks.onFeatureSelect?.('right', selection, position)
    },
    ...(callbacks.onFeatureChoices
      ? {
          onFeatureChoices(
            selections: readonly FeatureSelectionV1[],
            position: FeatureScreenPositionV1,
          ) {
            callbacks.onFeatureChoices?.('right', selections, position)
          },
        }
      : {}),
    onFeatureClear: callbacks.onFeatureClear,
    onFeaturePosition(position) {
      callbacks.onFeaturePosition?.('right', position)
    },
  }

  const attachSecondary = (
    container: HTMLElement,
    layers: RenderedComposition,
    featureInteractive = secondaryFeatureInteractive,
  ) => {
    if (disposed) return
    if (secondary && attachedSecondaryContainer === container) return
    if (secondary) {
      secondary.dispose()
      secondary = undefined
      attachedSecondaryContainer = undefined
    }

    const camera = primary?.getCamera()
    const secondaryInitialView: InitialView = camera
      ? { center: camera.center, zoom: camera.zoom, projection: currentProjection }
      : { ...initialView, projection: currentProjection }

    try {
      secondary = createViewportController({
        container,
        initialView: secondaryInitialView,
        interactionMode,
        ...(clickTolerance === undefined ? {} : { clickTolerance }),
        accessibleName,
        locale,
        layers,
        interactive: false,
        featureInteractive,
        ...(getEditableData ? { getEditableData } : {}),
        callbacks: secondaryCallbacks,
      })
      attachedSecondaryContainer = container
      if (camera) secondary.setCamera(camera)
      if (lastEditVisuals) secondary.setEditVisuals?.(toSecondaryEditVisuals(lastEditVisuals))
    } catch (error) {
      callbacks.onWarning({ kind: 'map', message: toMapError(error).message })
    }
  }

  const detachSecondary = () => {
    if (!secondary) return
    secondary.dispose()
    secondary = undefined
    attachedSecondaryContainer = undefined
  }

  try {
    primary = createViewportController({
      container: primaryContainer,
      initialView,
      interactionMode,
      ...(clickTolerance === undefined ? {} : { clickTolerance }),
      accessibleName,
      locale,
      layers: primaryLayers,
      interactive: true,
      featureInteractive: primaryFeatureInteractive,
      ...(getEditableData ? { getEditableData } : {}),
      callbacks: primaryCallbacks,
    })
  } catch (error) {
    callbacks.onFatal(toMapError(error))
    return createEmptyController()
  }

  if (secondaryContainer && secondaryLayers !== undefined) {
    attachSecondary(secondaryContainer, secondaryLayers, secondaryFeatureInteractive)
  }

  const resize = () => {
    if (disposed) return
    primary?.resize()
    secondary?.resize()
    synchronizeCamera()
  }
  const zoomIn = () => {
    if (disposed) return
    primary?.zoomIn()
  }
  const zoomOut = () => {
    if (disposed) return
    primary?.zoomOut()
  }
  const setProjection = (projection: MapProjection) => {
    if (disposed) return
    currentProjection = projection
    synchronizationSuspended = true
    try {
      primary?.setProjection(projection)
      secondary?.setProjection(projection)
      synchronizeCamera()
    } finally {
      synchronizationSuspended = false
    }
    synchronizeCamera()
  }
  const setLayers = (
    nextPrimaryLayers?: RenderedComposition,
    nextSecondaryLayers?: RenderedComposition,
  ) => {
    if (disposed) return
    if (nextPrimaryLayers === undefined && nextSecondaryLayers === undefined) return
    synchronizationSuspended = true
    try {
      if (nextPrimaryLayers !== undefined) {
        primary?.setLayers(nextPrimaryLayers)
      }
      if (nextSecondaryLayers !== undefined) {
        secondary?.setLayers(nextSecondaryLayers)
      }
      synchronizeCamera()
    } finally {
      synchronizationSuspended = false
    }
    synchronizeCamera()
  }

  return {
    resize,
    zoomIn,
    zoomOut,
    setProjection,
    setLayers,
    setComposition(primaryComposition, secondaryComposition) {
      if (disposed) return
      setLayers(primaryComposition, secondaryComposition)
    },
    attachSecondary,
    detachSecondary,
    zoomToFeature(pane, selection, select) {
      if (disposed) return
      synchronizationSuspended = true
      try {
        const target = pane === 'left' ? primary : secondary
        const other = pane === 'left' ? secondary : primary
        if (select) target?.zoomToFeature(selection, true)
        else target?.zoomToFeature(selection)
        const camera = target?.getCamera()
        if (camera) other?.setCamera(camera)
      } finally {
        synchronizationSuspended = false
      }
    },
    setHighlight(pane, geometry) {
      if (disposed) return
      ;(pane === 'left' ? primary : secondary)?.setHighlight(geometry)
    },
    refreshEditableData() {
      if (disposed) return
      primary?.refreshEditableData()
      secondary?.refreshEditableData()
    },
    setEditVisuals(visuals) {
      if (disposed) return
      lastEditVisuals = visuals
      primary?.setEditVisuals(visuals)
      secondary?.setEditVisuals(toSecondaryEditVisuals(visuals))
    },
    setPlacing(placing) {
      if (disposed) return
      primary?.setPlacing(placing)
    },
    setPadding(padding) {
      if (disposed) return
      primary?.setPadding(padding)
    },
    showPoint(coordinates, center, instant) {
      if (disposed) return
      primary?.showPoint(coordinates, center, instant)
      synchronizeCamera()
    },
    showBounds(bounds, fit) {
      if (disposed) return
      primary?.showBounds(bounds, fit)
      synchronizeCamera()
    },
    getCenter() {
      return disposed ? undefined : primary?.getCenter()
    },
    project(coordinates) {
      return disposed ? undefined : primary?.project(coordinates)
    },
    offsetPoint(coordinates, dx, dy) {
      return disposed ? undefined : primary?.offsetPoint(coordinates, dx, dy)
    },
    dispose() {
      if (disposed) return
      disposed = true
      detachSecondary()
      primary?.dispose()
    },
  }
}

function toSecondaryEditVisuals(visuals?: EditVisuals): EditVisuals | undefined {
  if (!visuals) return undefined
  return {
    ...visuals,
    draggable: false,
    ...(visuals.shape ? { shape: { ...visuals.shape, interactive: false } } : {}),
  }
}

function toMapError(error: unknown): Error {
  return error instanceof Error ? error : new Error('MapLibre could not start')
}

function createEmptyController(): SwipeController {
  return {
    resize() {},
    zoomIn() {},
    zoomOut() {},
    setProjection() {},
    setLayers() {},
    setComposition() {},
    attachSecondary() {},
    detachSecondary() {},
    zoomToFeature() {},
    setHighlight() {},
    refreshEditableData() {},
    setEditVisuals() {},
    setPlacing() {},
    setPadding() {},
    showPoint() {},
    showBounds() {},
    getCenter() {
      return undefined
    },
    project() {
      return undefined
    },
    offsetPoint() {
      return undefined
    },
    dispose() {},
  }
}
