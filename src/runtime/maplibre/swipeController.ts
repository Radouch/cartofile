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
  type MeasurementVisuals,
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
  onFeatureResolve?(pane: 'left' | 'right', selection: FeatureSelectionV1, resolved: FeatureSelectionV1): void
  onMapPoint?(coordinates: Coordinates): boolean
  onMapPointer?(coordinates: Coordinates | undefined): void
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
  /** Whether the grid is shown at first. Without a value there is no grid. */
  graticule?: boolean
  getEditableData?(sourceId: string): RenderedEditableCollection | undefined
  callbacks: SwipeControllerCallbacks
}

export interface SwipeController {
  resize(): void
  restoreExtent(view: InitialView): void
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
  getCamera(): ViewportCamera | undefined
  selectFeature(selection: FeatureSelectionV1): void
  zoomToFeature(pane: 'left' | 'right', selection: FeatureSelectionV1, select?: boolean, pointZoom?: number): void
  setHighlight(pane: 'left' | 'right', geometry?: unknown): void
  setSelectionHighlight(pane: 'left' | 'right', selection?: FeatureSelectionV1): void
  refreshEditableData(): void
  setEditVisuals(visuals?: EditVisuals): void
  setMeasurement(visuals?: MeasurementVisuals): void
  setGraticule(visible: boolean): void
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
  graticule,
  getEditableData,
  callbacks,
}: CreateSwipeControllerOptions): SwipeController {
  let synchronizationSuspended = false
  let disposed = false
  let readyReported = false
  let currentProjection: MapProjection = initialView.projection
  let lastEditVisuals: EditVisuals | undefined
  let lastMeasurement: MeasurementVisuals | undefined
  let primary: ViewportController | undefined
  let secondary: ViewportController | undefined
  let attachedSecondaryContainer: HTMLElement | undefined

  const withoutCameraSync = (update: () => void) => {
    const wasSuspended = synchronizationSuspended
    synchronizationSuspended = true
    try {
      update()
    } finally {
      synchronizationSuspended = wasSuspended
    }
  }

  const mirrorCamera = (target: ViewportController | undefined, camera: ViewportCamera) => {
    // MapLibre emits a move event from setCamera too. Do not send that event back to the
    // pane driving the gesture, or it will interrupt the animation or cause a feedback loop.
    withoutCameraSync(() => target?.setCamera(camera))
  }

  const synchronizeCamera = (report = false) => {
    if (disposed || synchronizationSuspended) return
    const camera = primary?.getCamera()
    if (!camera) return
    mirrorCamera(secondary, camera)
    if (report) callbacks.onCameraChange?.(camera)
  }

  const onCameraChange = (pane: 'left' | 'right', camera: ViewportCamera) => {
    if (disposed || synchronizationSuspended) return
    mirrorCamera(pane === 'left' ? secondary : primary, camera)
    callbacks.onCameraChange?.(camera)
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
      onCameraChange('left', camera)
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
    onFeatureResolve(selection, resolved) {
      callbacks.onFeatureResolve?.('left', selection, resolved)
    },
    ...(callbacks.onMapPoint ? { onMapPoint: callbacks.onMapPoint } : {}),
    ...(callbacks.onMapPointer ? { onMapPointer: callbacks.onMapPointer } : {}),
    ...(callbacks.onEditMove ? { onEditMove: callbacks.onEditMove } : {}),
    ...(callbacks.onShapeChange ? { onShapeChange: callbacks.onShapeChange } : {}),
  }

  const secondaryCallbacks: ViewportControllerCallbacks = {
    onReady() {},
    onWarning: callbacks.onWarning,
    onFatal(error) {
      callbacks.onWarning({ kind: 'map', message: error.message })
    },
    onCameraChange(camera) {
      onCameraChange('right', camera)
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
    onFeatureResolve(selection, resolved) {
      callbacks.onFeatureResolve?.('right', selection, resolved)
    },
  }

  const detachSecondary = () => {
    attachedSecondaryContainer = undefined
    secondary?.dispose()
    secondary = undefined
  }

  const attachSecondary = (
    container: HTMLElement,
    layers: RenderedComposition,
    featureInteractive = secondaryFeatureInteractive,
  ) => {
    if (disposed) return
    if (secondary && attachedSecondaryContainer === container) return
    detachSecondary()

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
        ...(graticule === undefined ? {} : { graticule }),
        accessibleName,
        locale,
        layers,
        interactive: true,
        featureInteractive,
        ...(getEditableData ? { getEditableData } : {}),
        callbacks: secondaryCallbacks,
      })
      attachedSecondaryContainer = container
      if (camera) mirrorCamera(secondary, camera)
      if (lastEditVisuals) secondary.setEditVisuals?.(toSecondaryEditVisuals(lastEditVisuals))
      if (lastMeasurement) secondary.setMeasurement(lastMeasurement)
    } catch (error) {
      callbacks.onWarning({ kind: 'map', message: toMapError(error).message })
    }
  }

  try {
    primary = createViewportController({
      container: primaryContainer,
      initialView,
      interactionMode,
      ...(clickTolerance === undefined ? {} : { clickTolerance }),
      ...(graticule === undefined ? {} : { graticule }),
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
    withoutCameraSync(() => {
      primary?.resize()
      secondary?.resize()
    })
    synchronizeCamera(true)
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
    withoutCameraSync(() => {
      primary?.setProjection(projection)
      secondary?.setProjection(projection)
    })
    synchronizeCamera(true)
  }
  const setLayers = (
    nextPrimaryLayers?: RenderedComposition,
    nextSecondaryLayers?: RenderedComposition,
  ) => {
    if (disposed) return
    if (nextPrimaryLayers === undefined && nextSecondaryLayers === undefined) return
    withoutCameraSync(() => {
      if (nextPrimaryLayers !== undefined) primary?.setLayers(nextPrimaryLayers)
      if (nextSecondaryLayers !== undefined) secondary?.setLayers(nextSecondaryLayers)
    })
    synchronizeCamera()
  }

  return {
    resize,
    restoreExtent({ center, zoom }) {
      if (disposed) return
      withoutCameraSync(() => primary?.setCamera({ center: [...center], zoom, bearing: 0, pitch: 0 }))
      synchronizeCamera(true)
    },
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
    getCamera: () => primary?.getCamera(),
    selectFeature(selection) {
      if (!disposed) primary?.selectFeature(selection)
    },
    zoomToFeature(pane, selection, select, pointZoom) {
      if (disposed) return
      const target = pane === 'left' ? primary : secondary
      if (pointZoom !== undefined) target?.zoomToFeature(selection, select, pointZoom)
      else if (select) target?.zoomToFeature(selection, true)
      else target?.zoomToFeature(selection)
    },
    setHighlight(pane, geometry) {
      if (disposed) return
      ;(pane === 'left' ? primary : secondary)?.setHighlight(geometry)
    },
    setSelectionHighlight(pane, selection) {
      if (disposed) return
      ;(pane === 'left' ? primary : secondary)?.setSelectionHighlight(selection)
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
    setMeasurement(visuals) {
      if (disposed) return
      lastMeasurement = visuals
      primary?.setMeasurement(visuals)
      secondary?.setMeasurement(visuals)
    },
    setGraticule(visible) {
      if (disposed || graticule === undefined) return
      graticule = visible
      primary?.setGraticule(visible)
      secondary?.setGraticule(visible)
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
    restoreExtent() {},
    zoomIn() {},
    zoomOut() {},
    setProjection() {},
    setLayers() {},
    setComposition() {},
    attachSecondary() {},
    detachSecondary() {},
    getCamera: () => undefined,
    selectFeature() {},
    zoomToFeature() {},
    setHighlight() {},
    setSelectionHighlight() {},
    refreshEditableData() {},
    setEditVisuals() {},
    setMeasurement() {},
    setGraticule() {},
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
