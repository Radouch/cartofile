import type {
  FeatureScreenPositionV1,
  FeatureSelectionV1,
  InitialView,
  MapProjection,
} from '../types'
import {
  createViewportController,
  type MapWarning,
  type ViewportController,
  type ViewportControllerCallbacks,
} from './viewportController'
import type { RenderedComposition } from './createConfiguredStyle'

export interface SwipeControllerCallbacks {
  onReady(): void
  onWarning(warning: MapWarning): void
  onFatal(error: Error): void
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
}

export interface CreateSwipeControllerOptions {
  primaryContainer: HTMLElement
  secondaryContainer: HTMLElement
  initialView: InitialView
  interactionMode: 'direct' | 'cooperative'
  accessibleName: string
  locale?: Readonly<Record<string, string>>
  primaryLayers: RenderedComposition
  secondaryLayers: RenderedComposition
  primaryFeatureInteractive?: boolean
  secondaryFeatureInteractive?: boolean
  /** How many pixels around a click or tap count as hitting a feature. */
  clickTolerance?: number
  callbacks: SwipeControllerCallbacks
}

export interface SwipeController {
  resize(): void
  zoomIn(): void
  zoomOut(): void
  setProjection(projection: MapProjection): void
  setLayers(primary: RenderedComposition, secondary: RenderedComposition): void
  setComposition(primary: RenderedComposition, secondary: RenderedComposition): void
  zoomToFeature(pane: 'left' | 'right', selection: FeatureSelectionV1): void
  setHighlight(pane: 'left' | 'right', geometry?: unknown): void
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
  callbacks,
}: CreateSwipeControllerOptions): SwipeController {
  let synchronizationSuspended = false
  let disposed = false
  let readyReported = false
  let primary: ViewportController | undefined
  let secondary: ViewportController | undefined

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
    onCameraChange: synchronizeCamera,
    onFeatureSelect(selection, position) {
      callbacks.onFeatureSelect?.('left', selection, position)
    },
    ...(callbacks.onFeatureChoices ? {
      onFeatureChoices(selections: readonly FeatureSelectionV1[], position: FeatureScreenPositionV1) {
        callbacks.onFeatureChoices?.('left', selections, position)
      },
    } : {}),
    onFeatureClear: callbacks.onFeatureClear,
    onFeaturePosition(position) {
      callbacks.onFeaturePosition?.('left', position)
    },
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
    ...(callbacks.onFeatureChoices ? {
      onFeatureChoices(selections: readonly FeatureSelectionV1[], position: FeatureScreenPositionV1) {
        callbacks.onFeatureChoices?.('right', selections, position)
      },
    } : {}),
    onFeatureClear: callbacks.onFeatureClear,
    onFeaturePosition(position) {
      callbacks.onFeaturePosition?.('right', position)
    },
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
      callbacks: primaryCallbacks,
    })
  } catch (error) {
    callbacks.onFatal(toMapError(error))
    return createEmptyController()
  }

  try {
    secondary = createViewportController({
      container: secondaryContainer,
      initialView,
      interactionMode,
      ...(clickTolerance === undefined ? {} : { clickTolerance }),
      accessibleName,
      locale,
      layers: secondaryLayers,
      interactive: false,
      featureInteractive: secondaryFeatureInteractive,
      callbacks: secondaryCallbacks,
    })
  } catch (error) {
    callbacks.onWarning({ kind: 'map', message: toMapError(error).message })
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
    nextPrimaryLayers: RenderedComposition,
    nextSecondaryLayers: RenderedComposition,
  ) => {
    if (disposed) return
    synchronizationSuspended = true
    try {
      primary?.setLayers(nextPrimaryLayers)
      secondary?.setLayers(nextSecondaryLayers)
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
    zoomToFeature(pane, selection) {
      if (disposed) return
      synchronizationSuspended = true
      try {
        const target = pane === 'left' ? primary : secondary
        const other = pane === 'left' ? secondary : primary
        target?.zoomToFeature(selection)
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
    dispose() {
      if (disposed) return
      disposed = true
      secondary?.dispose()
      primary?.dispose()
    },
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
    zoomToFeature() {},
    setHighlight() {},
    dispose() {},
  }
}
