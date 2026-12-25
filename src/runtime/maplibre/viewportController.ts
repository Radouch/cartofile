import {
  Map as MapLibreMap, Marker, type AddLayerObject, type ErrorEvent, type ExpressionSpecification,
  type FilterSpecification, type GeoJSONSource, type MapGeoJSONFeature, type MapMouseEvent, type StyleSpecification,
} from 'maplibre-gl'

import type { Feature, Geometry } from 'geojson'

import { EDIT_RENDER_KEY, type Coordinates, type RenderedEditableCollection } from '../editing/featureData'
import { nearestPosition, shapeGeometry, type Bounds, type ShapeKind } from '../editing/geometry'
import {
  supportsLayerOpacity,
  type FeatureScreenPositionV1,
  type FeatureSelectionV1,
  type InitialView,
  type MapLayerV2,
  type MapProjection,
} from '../types'
import {
  createConfiguredStyle,
  getEffectiveLayerOpacity,
  normalizeRenderedComposition,
  type RenderedComposition,
  type RenderedLayerComposition,
} from './createConfiguredStyle'
import {
  createFeatureRenderPlan,
  getFeatureSourceId,
  getFeatureImageName,
  type FeatureImageAssetV1,
} from './featureStyle'
import {
  addFeatureSelectionStyle, createSelectionMark, resolveSelection, selectionPointLayerIds, SELECTION_SOURCE_ID,
} from './featureSelectionStyle'
import {
  POLAR_NO_DATA_FILL_LAYER_ID,
  setPolarNoDataMaskVisibility,
} from './polarNoDataMask'
import {
  createGraticule, GRATICULE_LAYER_IDS, GRATICULE_SOURCE_ID, graticuleCovers, type Graticule, type GraticuleView,
} from './graticule'
import { createShapeHandles, type EditableShape } from './shapeHandles'

export interface ViewportCamera {
  center: [longitude: number, latitude: number]
  zoom: number
  bearing: number
  pitch: number
}

/** Which part of the map a non-fatal warning is about. */
export type MapWarningKind = 'tiles' | 'featureSymbols' | 'map'

export interface MapWarning {
  readonly kind: MapWarningKind
  readonly message: string
}

export interface ViewportControllerCallbacks {
  onReady(): void
  onWarning(warning: MapWarning): void
  onFatal(error: Error): void
  onCameraChange?(camera: ViewportCamera): void
  onFeatureSelect?(selection: FeatureSelectionV1, position: FeatureScreenPositionV1): void
  /**
   * Reports every feature near a click when there is more than one, so the user can choose.
   * Points come first, then lines, then areas. Without this callback the first one is selected.
   */
  onFeatureChoices?(selections: readonly FeatureSelectionV1[], position: FeatureScreenPositionV1): void
  onFeatureClear?(): void
  onFeaturePosition?(position: FeatureScreenPositionV1): void
  /** Reports the highlighted selection again once its exact geometry and id were found in the source data. */
  onFeatureResolve?(selection: FeatureSelectionV1, resolved: FeatureSelectionV1): void
  onMapPoint?(coordinates: Coordinates): boolean
  /** Reports the place under the mouse, or undefined when the mouse leaves the map. */
  onMapPointer?(coordinates: Coordinates | undefined): void
  /** Reports the new position while the edited point's marker is dragged or nudged with arrow keys. */
  onEditMove?(coordinates: Coordinates): void
  /** Reports the vertices while a line's or area's handles are dragged; final is true when the change ends. */
  onShapeChange?(vertices: Coordinates[], final: boolean): void
}

export interface EditSymbol {
  readonly image?: string
  readonly color?: string
}

/** What the map draws while features are being edited. */
export interface EditVisuals {
  /** A glow around a selected line or area; red when it is about to be deleted. */
  readonly selectedShape?: { readonly geometry: Geometry; readonly tone: 'select' | 'danger' }
  /** The line or area being edited, with handles on its vertices. */
  readonly shape?: EditableShape & { readonly selectedVertex?: number }
  /** The line or area as it was before editing, drawn dashed. */
  readonly originalShape?: Geometry
  /** A new line or area while its vertices are placed. Without a cursor, the line follows the mouse. */
  readonly drawing?: {
    readonly kind: ShapeKind
    readonly vertices: readonly Coordinates[]
    readonly color?: string
    readonly cursor?: Coordinates
  }
  /** A ring around a selected point; red when it is about to be deleted. */
  readonly selected?: { readonly coordinates: Coordinates; readonly tone: 'select' | 'danger'; readonly symbol?: EditSymbol }
  /** Where the point was before it was moved. */
  readonly original?: Coordinates
  /** Where the point is now, drawn with its own symbol. */
  readonly position?: Coordinates
  readonly symbol?: EditSymbol
  readonly draggable?: boolean
  /** The accessible name of the movable marker. */
  readonly label?: string
}

/** What the map draws while a reader measures. */
export interface MeasurementVisuals {
  readonly kind: 'Point' | ShapeKind
  readonly vertices: readonly Coordinates[]
  /** The measured parts of a route, each with its length. */
  readonly segments?: readonly MeasuredSegment[]
  /** The part between the last placed point and the mouse. */
  readonly live?: MeasuredSegment
}

export interface MeasuredSegment {
  readonly path: readonly Coordinates[]
  readonly label: string
}

export interface CreateViewportControllerOptions {
  container: HTMLElement
  initialView: InitialView
  interactionMode: 'direct' | 'cooperative'
  accessibleName: string
  locale?: Readonly<Record<string, string>>
  layers?: RenderedComposition
  initialLayers?: RenderedComposition
  interactive: boolean
  featureInteractive?: boolean
  /** Whether the grid of meridians and parallels is shown. Without a value the map has no grid to turn on. */
  graticule?: boolean
  /** How many pixels around a click or tap count as hitting a feature. */
  clickTolerance?: number
  getEditableData?(sourceId: string): RenderedEditableCollection | undefined
  callbacks: ViewportControllerCallbacks
}

export interface ViewportController {
  resize(): void
  zoomIn(): void
  zoomOut(): void
  setProjection(projection: MapProjection): void
  setLayers(layers: RenderedComposition): void
  setComposition(composition: RenderedComposition): void
  selectFeature(selection: FeatureSelectionV1): void
  zoomToFeature(selection: FeatureSelectionV1, select?: boolean, pointZoom?: number): void
  refreshEditableData(): void
  setEditVisuals(visuals?: EditVisuals): void
  setMeasurement(visuals?: MeasurementVisuals): void
  setGraticule(visible: boolean): void
  /** Makes one feature glow on the map, for example while it is focused in a list of choices. */
  setHighlight(geometry?: unknown): void
  setSelectionHighlight(selection?: FeatureSelectionV1): void
  /** Shows a crosshair cursor while a click on the map places a point, and turns off double-click zoom. */
  setPlacing(placing: boolean): void
  /** Keeps part of the map clear, for example under a bottom sheet. Centering and fitting respect it. */
  setPadding(padding: { readonly top?: number; readonly right?: number; readonly bottom?: number; readonly left?: number }): void
  /** Moves the map so the point is in view, or at the center of the free area when center is true. */
  showPoint(coordinates: Coordinates, center?: boolean, instant?: boolean): void
  /** Moves and zooms out the map, when needed, so the whole area is in view. */
  showBounds(bounds: Bounds, fit?: boolean): void
  /** The point at the center of the free area. */
  getCenter(): Coordinates | undefined
  project(coordinates: Coordinates): FeatureScreenPositionV1 | undefined
  /** The place a number of screen pixels away from the given one, for moving a point with arrow keys. */
  offsetPoint(coordinates: Coordinates, dx: number, dy: number): Coordinates | undefined
  getCamera(): ViewportCamera | undefined
  setCamera(camera: ViewportCamera): void
  dispose(): void
}

const MERCATOR_NAVIGATION_LATITUDE = 84
const EDIT_OVERLAY_ID = 'emc-edit-overlay'
const MEASURE_COLOR = '#0a66c2'
/** The default number of pixels around a click or tap that count as hitting a feature. */
export const DEFAULT_CLICK_TOLERANCE_PX = 8

export function createViewportController({
  container,
  initialView,
  interactionMode,
  accessibleName,
  locale,
  layers,
  initialLayers,
  interactive,
  featureInteractive = false,
  graticule: graticuleVisible,
  clickTolerance = DEFAULT_CLICK_TOLERANCE_PX,
  getEditableData,
  callbacks,
}: CreateViewportControllerOptions): ViewportController {
  let map: MapLibreMap | undefined
  let graticule: Graticule | undefined
  const initialComposition = normalizeRenderedComposition(layers ?? initialLayers ?? [])

  try {
    map = new MapLibreMap({
      center: [...initialView.center] as [number, number],
      zoom: initialView.zoom,
      bearing: 0,
      pitch: 0,
      maxPitch: 0,
      attributionControl: false,
      container,
      style: buildStyle(initialComposition, initialView.projection),
      interactive,
      locale,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      cooperativeGestures: interactive && interactionMode === 'cooperative',
    })
    map.touchZoomRotate.disableRotation()
    const canvas = map.getCanvas()
    if (interactive || featureInteractive) {
      canvas.setAttribute('aria-label', accessibleName)
    } else {
      canvas.setAttribute('aria-hidden', 'true')
    }
  } catch (error) {
    map?.remove()
    callbacks.onFatal(toMapError(error))
    return createEmptyController()
  }

  const viewport = map
  let disposed = false
  let readyReported = false
  let currentProjection = initialView.projection
  let currentComposition = initialComposition
  const initialFeaturePlan = createFeatureRenderPlan(initialComposition.features ?? [])
  let currentFeatureGroups = initialFeaturePlan.groups
  let currentFeatureImages = initialFeaturePlan.images
  const loadingFeatureImages = new Set<string>()
  let selectedFeature: FeatureSelectionV1 | undefined
  /** Where the list of choices was opened, so it can follow the map while it moves. */
  let choicesAnchor: readonly [longitude: number, latitude: number] | undefined
  let highlight: Geometry | undefined
  let selectionHighlight: FeatureSelectionV1 | undefined
  let fullSelectionGeometry: Geometry | undefined
  let lastSelectionMark: { source: GeoJSONSource; selection?: FeatureSelectionV1; geometry?: Geometry; metrics: string } | undefined
  const editMarkers = createEditMarkers()
  // Parts of the map covered by the editor's panels. Unlike MapLibre padding, they never move the map.
  let editInsets = { top: 0, right: 0, bottom: 0, left: 0 }
  let editVisuals: EditVisuals | undefined
  let drawingCursor: Coordinates | undefined
  let measurement: MeasurementVisuals | undefined
  let overlayData: unknown
  const shapeHandles = createShapeHandles(viewport, (vertices, final) => {
    if (!disposed) callbacks.onShapeChange?.(vertices, final)
  }, () => syncOverlay())
  const lastEditableData = new WeakMap<GeoJSONSource, RenderedEditableCollection>()
  const projectionZooms: Partial<Record<MapProjection, number>> = {
    [initialView.projection]: initialView.zoom,
  }

  const reportReady = () => {
    if (disposed || readyReported) return
    readyReported = true
    callbacks.onReady()
  }

  const reportWarning = (event: ErrorEvent) => {
    if (disposed) return
    const fromSource = 'sourceId' in event || 'tile' in event
    callbacks.onWarning({
      kind: fromSource ? 'tiles' : 'map',
      message: event.error?.message ?? (fromSource ? 'A map tile could not be loaded' : 'Map error'),
    })
  }

  const reportCameraChange = () => {
    if (disposed) return
    syncGraticule()
    callbacks.onCameraChange?.(readCamera(viewport))
    reportFeaturePosition()
  }

  const reportFeaturePosition = () => {
    const anchor = selectionHighlight?.anchor ?? selectedFeature?.anchor ?? choicesAnchor
    if (!anchor) return
    callbacks.onFeaturePosition?.(projectFeatureAnchor(viewport, anchor))
  }

  const reportFeatureClear = () => {
    selectedFeature = undefined
    choicesAnchor = undefined
    callbacks.onFeatureClear?.()
  }

  const reportFeatureSelect = (selection: FeatureSelectionV1) => {
    selectedFeature = selection
    choicesAnchor = undefined
    callbacks.onFeatureSelect?.(selection, projectFeatureAnchor(viewport, selection.anchor))
  }

  const reportFeatureChoices = (
    selections: readonly FeatureSelectionV1[],
    anchor: readonly [longitude: number, latitude: number],
  ) => {
    selectedFeature = undefined
    choicesAnchor = anchor
    callbacks.onFeatureChoices?.(selections, projectFeatureAnchor(viewport, anchor))
  }

  const handleFeaturePoint = (
    point: { readonly x: number; readonly y: number },
    anchor: readonly [longitude: number, latitude: number],
  ) => {
    if (disposed || currentFeatureGroups.length === 0) return

    let renderedFeatures: MapGeoJSONFeature[]
    try {
      renderedFeatures = viewport.queryRenderedFeatures(
        [
          [point.x - clickTolerance, point.y - clickTolerance],
          [point.x + clickTolerance, point.y + clickTolerance],
        ],
        {
          layers: currentFeatureGroups.flatMap((group) => group.selectableLayerIds),
        },
      )
    } catch {
      reportFeatureClear()
      return
    }

    const selections = collectFeatureCandidates(renderedFeatures, currentFeatureGroups, anchor)
    const first = selections[0]
    if (!first) reportFeatureClear()
    else if (selections.length > 1 && callbacks.onFeatureChoices) reportFeatureChoices(selections, anchor)
    else reportFeatureSelect(first)
  }

  const handleFeatureClick = (event: MapMouseEvent) => {
    const coordinates: Coordinates = [event.lngLat.lng, event.lngLat.lat]
    if (callbacks.onMapPoint?.(coordinates)) return
    handleFeaturePoint(event.point, coordinates)
  }
  const canvas = viewport.getCanvas()
  const handleNativeFeatureClick = (event: MouseEvent) => {
    const bounds = canvas.getBoundingClientRect()
    const point = { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
    const anchor = viewport.unproject([point.x, point.y])
    handleFeaturePoint(point, [anchor.lng, anchor.lat])
  }

  const mouseMoveHandler = (event: MapMouseEvent) => {
    callbacks.onMapPointer?.([event.lngLat.lng, event.lngLat.lat])
    if (!editVisuals?.drawing || editVisuals.drawing.cursor) return
    drawingCursor = [event.lngLat.lng, event.lngLat.lat]
    syncOverlay()
  }
  const mouseOutHandler = () => {
    callbacks.onMapPointer?.(undefined)
    if (!drawingCursor) return
    drawingCursor = undefined
    syncOverlay()
  }

  const loadHandler = () => reportReady()
  viewport.once('load', loadHandler)
  viewport.once('render', loadHandler)
  if (typeof viewport.loaded === 'function' && viewport.loaded()) reportReady()
  viewport.on('error', reportWarning)
  viewport.on('move', reportCameraChange)
  viewport.on('mousemove', mouseMoveHandler)
  viewport.on('mouseout', mouseOutHandler)
  if (featureInteractive && interactive) viewport.on('click', handleFeatureClick)
  if (featureInteractive && !interactive) canvas.addEventListener('click', handleNativeFeatureClick)
  const styleDataHandler = () => {
    void loadFeatureImages(viewport, currentFeatureImages, callbacks.onWarning, loadingFeatureImages).then(syncSelectionHighlight)
    refreshEditableData()
    syncOverlay()
    syncSelectionHighlight()
    shapeHandles.restore()
  }
  viewport.on('styledata', styleDataHandler)

  return {
    resize() {
      if (disposed) return
      viewport.resize()
      syncGraticule()
      reportFeaturePosition()
    },
    zoomIn() {
      if (disposed) return
      viewport.zoomIn({ duration: prefersReducedMotion() ? 0 : 250 })
    },
    zoomOut() {
      if (disposed) return
      viewport.zoomOut({ duration: prefersReducedMotion() ? 0 : 250 })
    },
    setProjection(projection) {
      if (disposed || projection === currentProjection) return

      viewport.stop()
      const camera = readCamera(viewport)
      projectionZooms[currentProjection] = camera.zoom

      viewport.setProjection({ type: projection })
      setPolarNoDataMaskVisibility(viewport, projection)
      const projectedCamera = applyCameraForProjection(
        viewport,
        {
          ...camera,
          zoom: projectionZooms[projection] ?? camera.zoom,
        },
        projection,
      )
      projectionZooms[projection] = projectedCamera.zoom
      currentProjection = projection
      syncGraticule()
      reportFeaturePosition()
    },
    setLayers(nextLayers) {
      if (disposed) return
      applyComposition(nextLayers)
    },
    setComposition(composition) {
      if (disposed) return
      applyComposition(composition)
    },
    getCamera() {
      if (disposed) return undefined
      return readCamera(viewport)
    },
    setCamera(camera) {
      if (disposed) return
      viewport.jumpTo(camera)
      reportFeaturePosition()
    },
    selectFeature(selection) {
      if (!disposed) reportFeatureSelect(selection)
    },
    zoomToFeature(selection, select, pointZoom) {
      if (disposed) return
      if (select) reportFeatureSelect(selection)
      // The list this feature was chosen from stays within reach of the zoomed map.
      else if (choicesAnchor) choicesAnchor = selection.anchor
      zoomToFeature(viewport, selection, pointZoom)
      reportFeaturePosition()
    },
    refreshEditableData,
    setHighlight(geometry) {
      if (disposed) return
      highlight = isGeometry(geometry) ? geometry : undefined
      syncOverlay()
    },
    setSelectionHighlight(selection) {
      if (disposed || selection === selectionHighlight) return
      selectionHighlight = selection
      fullSelectionGeometry = selection?.fromSource && isGeometry(selection.geometry) ? selection.geometry : undefined
      syncSelectionHighlight()
      if (!selection) return
      reportFeaturePosition()
      if (selection.fromSource) return
      const layer = currentComposition.features?.find(({ id }) => id === selection.layerId)
      const source = layer && viewport.getSource<GeoJSONSource>(getFeatureSourceId(layer.source.id))
      // Any in-flight lookup for an earlier selection must not restore a mark after it was closed.
      if (source?.type === 'geojson' && typeof source.getData === 'function') {
        void source.getData().then((data) => {
          if (disposed || selectionHighlight !== selection) return
          const resolved = resolveSelection(data, selection)
          if (!resolved) return
          fullSelectionGeometry = isGeometry(resolved.geometry) ? resolved.geometry : undefined
          syncSelectionHighlight()
          callbacks.onFeatureResolve?.(selection, resolved)
        }).catch(() => { /* Keep the rendered geometry if source data is unavailable. */ })
      }
    },
    setEditVisuals(visuals) {
      if (disposed) return
      editMarkers.update(visuals)
      if (!visuals?.drawing) drawingCursor = undefined
      editVisuals = visuals
      shapeHandles.update(visuals?.shape)
      syncOverlay()
    },
    setMeasurement(visuals) {
      if (disposed) return
      measurement = visuals
      syncOverlay()
    },
    setGraticule(visible) {
      if (disposed || graticuleVisible === undefined || visible === graticuleVisible) return
      graticuleVisible = visible
      syncGraticule()
      for (const id of GRATICULE_LAYER_IDS) {
        if (viewport.getLayer(id)) viewport.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none')
      }
    },
    setPlacing(placing) {
      if (disposed) return
      viewport.getCanvas().style.cursor = placing ? 'crosshair' : ''
      // A double click finishes a line, so it must not zoom the map as well.
      if (placing) viewport.doubleClickZoom.disable()
      else if (interactive) viewport.doubleClickZoom.enable()
    },
    setPadding(padding) {
      if (disposed) return
      editInsets = { top: 0, right: 0, bottom: 0, left: 0, ...padding }
    },
    showPoint(coordinates, center = false, instant = false) {
      if (disposed) return
      const { top, right, bottom, left } = editInsets
      const canvas = viewport.getCanvas()
      const point = viewport.project(coordinates)
      const margin = 48
      const inView = point.x >= left + margin && point.x <= canvas.clientWidth - right - margin &&
        point.y >= top + margin && point.y <= canvas.clientHeight - bottom - margin
      if (!center && inView) return
      const offset: [number, number] = [(left - right) / 2, (top - bottom) / 2]
      if (instant) {
        viewport.jumpTo({ center: coordinates })
        viewport.panBy([-offset[0], -offset[1]], { duration: 0 })
      } else {
        viewport.easeTo({ center: coordinates, offset, duration: prefersReducedMotion() ? 0 : 300 })
      }
    },
    showBounds([west, south, east, north], fit) {
      if (disposed) return
      const { top, right, bottom, left } = editInsets
      const canvas = viewport.getCanvas()
      const margin = 48
      const corners = [viewport.project([west, north]), viewport.project([east, south])]
      const inView = corners.every((point) => point.x >= left + margin && point.x <= canvas.clientWidth - right - margin &&
        point.y >= top + margin && point.y <= canvas.clientHeight - bottom - margin)
      if (inView && !fit) return
      try {
        viewport.fitBounds([[west, south], [east, north]], {
          padding: { top: top + margin, right: right + margin, bottom: bottom + margin, left: left + margin },
          maxZoom: fit ? 14 : viewport.getZoom(),
          duration: prefersReducedMotion() ? 0 : 300,
        })
      } catch {
        // The free part of the map is too small for the padding. The map stays where it is.
      }
    },
    offsetPoint(coordinates, dx, dy) {
      if (disposed) return undefined
      const point = viewport.project(coordinates)
      const next = viewport.unproject([point.x + dx, point.y + dy])
      return [next.lng, next.lat]
    },
    getCenter() {
      if (disposed) return undefined
      const canvas = viewport.getCanvas()
      const { top, right, bottom, left } = editInsets
      const center = viewport.unproject([
        (left + canvas.clientWidth - right) / 2,
        (top + canvas.clientHeight - bottom) / 2,
      ])
      return [center.lng, center.lat]
    },
    project(coordinates) {
      if (disposed) return undefined
      return projectFeatureAnchor(viewport, coordinates)
    },
    dispose() {
      if (disposed) return
      disposed = true
      viewport.off('load', loadHandler)
      viewport.off('render', loadHandler)
      viewport.off('error', reportWarning)
      viewport.off('move', reportCameraChange)
      viewport.off('mousemove', mouseMoveHandler)
      viewport.off('mouseout', mouseOutHandler)
      if (featureInteractive && interactive) viewport.off('click', handleFeatureClick)
      if (featureInteractive && !interactive) canvas.removeEventListener('click', handleNativeFeatureClick)
      viewport.off('styledata', styleDataHandler)
      editMarkers.update(undefined)
      shapeHandles.dispose()
      viewport.remove()
    },
  }

  function syncSelectionHighlight(): void {
    if (disposed) return
    const source = viewport.getSource?.<GeoJSONSource>(SELECTION_SOURCE_ID)
    if (!source) return
    const selection = selectionHighlight
    const layer = selection && currentComposition.features?.find(({ id }) => id === selection.layerId)
    const geometry = fullSelectionGeometry ?? (isGeometry(selection?.geometry) ? selection.geometry : undefined)
    const mark = selection && layer && geometry
      ? createSelectionMark(selection, geometry, layer, (ruleId) => {
          const image = viewport.getImage(getFeatureImageName(layer.id, ruleId))
          if (image) return { width: image.data.width / image.pixelRatio, height: image.data.height / image.pixelRatio }
        })
      : undefined
    const metrics = JSON.stringify(mark ? [mark.feature.properties, mark.translate] : [])
    if (lastSelectionMark?.source === source && lastSelectionMark.selection === selection &&
        lastSelectionMark.geometry === geometry && lastSelectionMark.metrics === metrics) return
    lastSelectionMark = { source, selection, geometry, metrics }
    for (const id of selectionPointLayerIds) {
      if (viewport.getLayer(id)) viewport.setPaintProperty(id, 'circle-translate', mark?.translate ?? [0, 0])
    }
    void source.setData({ type: 'FeatureCollection', features: mark ? [mark.feature] : [] })
      .catch(() => { /* The map may be disposed or changing its style. */ })
  }

  /**
   * Draws the editor's helper lines: glows, the original shape, the dashed guide and a line being drawn,
   * and the glow around a feature focused in a list of choices.
   */
  function overlayFeatures(visuals: EditVisuals | undefined): Feature[] {
    const features: Feature[] = []
    const add = (role: string, geometry: Geometry, color?: string, properties?: Feature['properties']) => {
      features.push({ type: 'Feature', properties: { role, ...(color ? { color } : {}), ...properties }, geometry })
    }
    if (measurement) addMeasurement(measurement, add)
    if (highlight) add(highlight.type === 'Point' || highlight.type === 'MultiPoint' ? 'hint-point' : 'hint', highlight)
    if (!visuals) return features
    if (visuals.selectedShape) add(visuals.selectedShape.tone === 'danger' ? 'danger' : 'halo', visuals.selectedShape.geometry)
    // The editor hides the feature being edited, so a shape without handles must be drawn here.
    if (visuals.shape && shapeHandles.isRefused()) {
      add('draw-line', shapeGeometry(visuals.shape.kind, visuals.shape.vertices), visuals.shape.color)
    }
    if (visuals.originalShape) add('original', visuals.originalShape)
    if (visuals.original && visuals.position &&
        (visuals.original[0] !== visuals.position[0] || visuals.original[1] !== visuals.position[1])) {
      add('original', { type: 'LineString', coordinates: [[...visuals.original], [...visuals.position]] })
    }
    const drawing = visuals.drawing
    if (drawing) {
      const placed = drawing.vertices.map(([lng, lat]) => [lng, lat])
      const color = drawing.color
      if (drawing.kind === 'Polygon' && placed.length >= 3) {
        add('draw-fill', { type: 'Polygon', coordinates: [[...placed, placed[0]!]] }, color)
      }
      if (placed.length >= 2) add('draw-line', { type: 'LineString', coordinates: placed }, color)
      const cursor = drawing.cursor ?? drawingCursor
      const last = placed[placed.length - 1]
      if (cursor && last) {
        const rubber = [last, [...cursor]]
        if (drawing.kind === 'Polygon' && placed.length >= 2) rubber.push(placed[0]!)
        add('rubber', { type: 'LineString', coordinates: rubber }, color)
      }
      placed.forEach((vertex, index) => {
        const closing = drawing.kind === 'Polygon' && index === 0 && placed.length >= 3
        add(closing ? 'draw-first' : 'draw-vertex', { type: 'Point', coordinates: vertex }, color)
      })
    }
    const selected = visuals.shape?.selectedVertex
    const vertex = selected === undefined ? undefined : visuals.shape?.vertices[selected]
    if (vertex) add('vertex-selected', { type: 'Point', coordinates: [...vertex] })
    return features
  }

  function addMeasurement(
    { kind, vertices, segments = [], live }: MeasurementVisuals,
    add: (role: string, geometry: Geometry, color?: string, properties?: Feature['properties']) => void,
  ): void {
    const line = (path: readonly Coordinates[]): Geometry => shapeGeometry('LineString', path)
    const label = ({ path, label: text }: MeasuredSegment, priority: number) => {
      const index = Math.floor(path.length / 2)
      const middle = path[index]
      if (!middle || !text) return
      // The label sits above the line, on the side where the line falls away from it.
      const before = viewport.project(path[index - 1] ?? middle)
      const after = viewport.project(path[index + 1] ?? middle)
      const falling = (after.x - before.x) * (after.y - before.y) >= 0
      add('measure-label', { type: 'Point', coordinates: [...middle] }, undefined, { text, priority, falling })
    }
    if (kind === 'Polygon') {
      const closed = vertices.length >= 3
      if (closed) add('draw-fill', shapeGeometry('Polygon', vertices), MEASURE_COLOR)
      if (vertices.length >= 2) add('draw-line', line(closed ? [...vertices, vertices[0]!] : vertices), MEASURE_COLOR)
    }
    for (const segment of segments) {
      add('draw-line', line(segment.path), MEASURE_COLOR)
      label(segment, 1)
    }
    if (live) {
      add('rubber', line(live.path), MEASURE_COLOR)
      label(live, 0)
    }
    for (const vertex of vertices) {
      if (kind === 'Point') add('hint-point', { type: 'Point', coordinates: [...vertex] })
      add('draw-vertex', { type: 'Point', coordinates: [...vertex] })
    }
  }

  function syncOverlay(): void {
    if (disposed) return
    const data = { type: 'FeatureCollection' as const, features: overlayFeatures(editVisuals) }
    const source = viewport.getSource<GeoJSONSource>(EDIT_OVERLAY_ID)
    if (source) {
      if (JSON.stringify(overlayData) !== JSON.stringify(data)) {
        overlayData = data
        void source.setData(data)
      }
      return
    }
    if (!data.features.length || !viewport.isStyleLoaded()) return
    overlayData = data
    viewport.addSource(EDIT_OVERLAY_ID, { type: 'geojson', data })
    const role = (...roles: string[]): FilterSpecification => ['in', ['get', 'role'], ['literal', roles]]
    const color: ExpressionSpecification = ['coalesce', ['get', 'color'], '#216869']
    const layers: AddLayerObject[] = [
      {
        id: EDIT_OVERLAY_ID + '-glow', type: 'line', source: EDIT_OVERLAY_ID, filter: role('halo', 'danger', 'hint'),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['match', ['get', 'role'], 'danger', '#b23a24', 'hint', '#0a66c2', '#216869'],
          'line-width': 11, 'line-opacity': ['match', ['get', 'role'], 'hint', 0.5, 0.4],
        },
      },
      {
        id: EDIT_OVERLAY_ID + '-fill', type: 'fill', source: EDIT_OVERLAY_ID, filter: role('draw-fill'),
        paint: { 'fill-color': color, 'fill-opacity': 0.18 },
      },
      {
        id: EDIT_OVERLAY_ID + '-original', type: 'line', source: EDIT_OVERLAY_ID, filter: role('original'),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#17231f', 'line-width': 2.5, 'line-dasharray': [2, 1.6], 'line-opacity': 0.75 },
      },
      {
        id: EDIT_OVERLAY_ID + '-line', type: 'line', source: EDIT_OVERLAY_ID, filter: role('draw-line'),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': color, 'line-width': 4 },
      },
      {
        id: EDIT_OVERLAY_ID + '-rubber', type: 'line', source: EDIT_OVERLAY_ID, filter: role('rubber'),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': color, 'line-width': 2.5, 'line-dasharray': [1.5, 1.5] },
      },
      {
        id: EDIT_OVERLAY_ID + '-vertex', type: 'circle', source: EDIT_OVERLAY_ID, filter: role('draw-vertex', 'draw-first'),
        paint: {
          'circle-radius': ['match', ['get', 'role'], 'draw-first', 8, 5],
          'circle-color': '#ffffff',
          'circle-stroke-color': ['match', ['get', 'role'], 'draw-first', color, '#17231f'],
          'circle-stroke-width': ['match', ['get', 'role'], 'draw-first', 3, 2],
        },
      },
      {
        id: EDIT_OVERLAY_ID + '-hint-point', type: 'circle', source: EDIT_OVERLAY_ID, filter: role('hint-point'),
        paint: {
          'circle-radius': 18, 'circle-color': '#0a66c2', 'circle-opacity': 0.18,
          'circle-stroke-color': '#0a66c2', 'circle-stroke-width': 3,
        },
      },
      {
        id: EDIT_OVERLAY_ID + '-selected', type: 'circle', source: EDIT_OVERLAY_ID, filter: role('vertex-selected'),
        paint: {
          'circle-radius': 12, 'circle-color': '#d24b32', 'circle-opacity': 0.15,
          'circle-stroke-color': '#d24b32', 'circle-stroke-width': 3,
        },
      },
      {
        // The style has no glyphs, so the map draws the text with a font of the reader's device.
        id: EDIT_OVERLAY_ID + '-label', type: 'symbol', source: EDIT_OVERLAY_ID, filter: role('measure-label'),
        layout: {
          'text-field': ['get', 'text'], 'text-size': 14, 'symbol-sort-key': ['get', 'priority'],
          'text-anchor': ['case', ['get', 'falling'], 'bottom-left', 'bottom-right'],
          'text-offset': ['case', ['get', 'falling'], ['literal', [0.3, -0.3]], ['literal', [-0.3, -0.3]]],
        },
        paint: { 'text-color': '#17231f', 'text-halo-color': '#ffffff', 'text-halo-width': 2.5 },
      },
    ]
    // The glow goes under the feature layers, so the selected line or area stays visible on top of it.
    const order = viewport.getStyle().layers.map((layer) => layer.id)
    const lowestFeatureLayer = currentFeatureGroups.flatMap((group) => group.selectableLayerIds)
      .filter((layerId) => order.includes(layerId))
      .sort((left, right) => order.indexOf(left) - order.indexOf(right))[0]
    for (const layer of layers) {
      viewport.addLayer(layer, layer.id === EDIT_OVERLAY_ID + '-glow' ? lowestFeatureLayer : undefined)
    }
  }

  function createEditMarkers() {
    let ring: Marker | undefined
    let ghost: Marker | undefined
    let point: Marker | undefined
    let pointKey = ''
    let dragging = false

    const symbolElement = (symbol: EditSymbol | undefined, className: string) => {
      const element = document.createElement('div')
      element.className = className
      if (symbol?.image) {
        const image = document.createElement('img')
        image.src = symbol.image
        image.alt = ''
        image.draggable = false
        element.append(image)
      } else {
        const dot = document.createElement('span')
        dot.className = 'map-edit-dot'
        if (symbol?.color) dot.style.backgroundColor = symbol.color
        element.append(dot)
      }
      return element
    }

    const nudge = (event: KeyboardEvent) => {
      const step = event.shiftKey ? 10 : 1
      const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key]
      if (!delta || !point) return
      // Keep the map's own keyboard handler from panning or rotating the map at the same time.
      event.preventDefault()
      event.stopPropagation()
      const position = viewport.project(point.getLngLat())
      const next = viewport.unproject([position.x + delta[0]!, position.y + delta[1]!])
      point.setLngLat(next)
      callbacks.onEditMove?.([next.lng, next.lat])
    }

    function update(visuals: EditVisuals | undefined) {
      const selected = visuals?.selected
      if (selected) {
        const element = ring?.getElement() ?? document.createElement('div')
        element.className = 'map-edit-ring' + (selected.tone === 'danger' ? ' map-edit-ring--danger' : '') +
          (selected.symbol?.image ? ' map-edit-ring--icon' : '')
        element.setAttribute('aria-hidden', 'true')
        ring ??= new Marker({ element }).setLngLat(selected.coordinates).addTo(viewport)
        ring.setLngLat(selected.coordinates)
      } else {
        ring?.remove()
        ring = undefined
      }

      if (visuals?.original && visuals.position) {
        ghost ??= new Marker({
          element: symbolElement(visuals.symbol, 'map-edit-ghost'),
          anchor: visuals.symbol?.image ? 'bottom' : 'center',
        })
          .setLngLat(visuals.original).addTo(viewport)
        ghost.getElement().setAttribute('aria-hidden', 'true')
        ghost.setLngLat(visuals.original)
      } else {
        ghost?.remove()
        ghost = undefined
      }

      const key = visuals?.position ? JSON.stringify([visuals.symbol, visuals.draggable]) : ''
      if (key !== pointKey) {
        point?.remove()
        point = undefined
        pointKey = key
      }
      if (!visuals?.position) return
      if (!point) {
        const element = symbolElement(visuals.symbol, 'map-edit-marker')
        const handle = document.createElement('span')
        handle.className = 'map-edit-marker__handle'
        element.append(handle)
        if (visuals.draggable) {
          element.classList.add('map-edit-marker--draggable')
          element.tabIndex = 0
          element.setAttribute('role', 'button')
          element.setAttribute('aria-label', visuals.label ?? '')
          element.addEventListener('keydown', nudge)
        } else {
          element.setAttribute('aria-hidden', 'true')
        }
        point = new Marker({ element, draggable: !!visuals.draggable, anchor: 'center' })
          .setLngLat(visuals.position).addTo(viewport)
        point.on('dragstart', () => { dragging = true })
        point.on('drag', () => {
          const { lng, lat } = point!.getLngLat()
          callbacks.onEditMove?.([lng, lat])
        })
        point.on('dragend', () => {
          dragging = false
          const { lng, lat } = point!.getLngLat()
          callbacks.onEditMove?.([lng, lat])
        })
      } else if (!dragging) {
        point.setLngLat(visuals.position)
      }
      if (visuals.draggable) point.getElement().setAttribute('aria-label', visuals.label ?? '')
    }

    return { update }
  }

  function applyComposition(nextComposition: RenderedComposition): void {
    const next = normalizeRenderedComposition(nextComposition)
    const nextFeaturePlan = createFeatureRenderPlan(next.features ?? [])
    const featureCompositionChanged = !sameFeatureComposition(
      currentComposition.features ?? [],
      next.features ?? [],
    )
    currentFeatureGroups = nextFeaturePlan.groups
    currentFeatureImages = nextFeaturePlan.images
    if (
      selectedFeature &&
      !currentFeatureGroups.some((group) => group.logicalLayerId === selectedFeature?.layerId)
    ) {
      reportFeatureClear()
    }
    if (!sameLayerSet(currentComposition.layers, next.layers)) {
      currentComposition = next
      rebuildStyle(next)
      return
    }

    if (!sameLayerOrder(currentComposition.layers, next.layers)) {
      if (currentComposition.features?.length || next.features?.length) {
        rebuildStyle(next)
      } else {
        moveLayersToOrder(viewport, next.layers)
      }
    } else if (featureCompositionChanged) {
      rebuildStyle(next)
    }
    applyOpacityChanges(viewport, currentComposition, next)
    currentComposition = next
  }

  function rebuildStyle(composition: RenderedLayerComposition): void {
    // A style replacement can recreate the overlay source or reset its paint.
    lastSelectionMark = undefined
    setStylePreservingCamera(viewport, buildStyle(composition, currentProjection))
  }

  function graticuleView(center: GraticuleView['center'], zoom: number, projection: MapProjection): GraticuleView {
    return { center, zoom, projection, width: container.clientWidth, height: container.clientHeight }
  }

  /** Draws new lines when the zoom needs another spacing or the map moves beyond the present ones. */
  function syncGraticule(): void {
    if (disposed || !graticuleVisible) return
    const { center, zoom } = readCamera(viewport)
    const view = graticuleView(center, zoom, currentProjection)
    if (graticule && graticuleCovers(graticule, view)) return
    graticule = createGraticule(view)
    const source = viewport.getSource<GeoJSONSource>(GRATICULE_SOURCE_ID)
    if (source) void source.setData(graticule.data)
  }

  function buildStyle(composition: RenderedLayerComposition, projection: MapProjection): StyleSpecification {
    if (graticuleVisible && !graticule) {
      graticule = createGraticule(graticuleView(initialView.center, initialView.zoom, projection))
    }
    const style = createConfiguredStyle(composition, projection,
      graticuleVisible === undefined ? undefined : { visible: graticuleVisible, graticule })
    if (composition.features?.length) addFeatureSelectionStyle(style)
    if (!getEditableData) return style
    for (const { source } of composition.features ?? []) {
      const data = getEditableData(source.id)
      const styleSource = style.sources[getFeatureSourceId(source.id)]
      if (data && styleSource?.type === 'geojson') {
        styleSource.data = data
        styleSource.promoteId = EDIT_RENDER_KEY
      }
    }
    return style
  }

  function refreshEditableData(): void {
    if (disposed || !getEditableData) return
    for (const { source } of currentComposition.features ?? []) {
      const data = getEditableData(source.id)
      const rendered = viewport.getSource<GeoJSONSource>(getFeatureSourceId(source.id))
      if (!data || rendered?.type !== 'geojson' || lastEditableData.get(rendered) === data) continue
      lastEditableData.set(rendered, data)
      void rendered.setData(data).catch((error: unknown) => {
        if (disposed || lastEditableData.get(rendered) !== data) return
        if (viewport.getSource(rendered.id) !== rendered) return
        lastEditableData.delete(rendered)
        callbacks.onWarning({ kind: 'map', message: toMapError(error).message })
      })
    }
  }
}

function createEmptyController(): ViewportController {
  return {
    resize() {},
    zoomIn() {},
    zoomOut() {},
    setProjection() {},
    setLayers() {},
    setComposition() {},
    selectFeature() {},
    zoomToFeature() {},
    refreshEditableData() {},
    setEditVisuals() {},
    setMeasurement() {},
    setGraticule() {},
    setHighlight() {},
    setSelectionHighlight() {},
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
    getCamera() {
      return undefined
    },
    setCamera() {},
    dispose() {},
  }
}

function toMapError(error: unknown): Error {
  return error instanceof Error ? error : new Error('MapLibre could not start')
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function getFeatureId(feature: MapGeoJSONFeature): string {
  if (feature.id !== undefined && feature.id !== null) return String(feature.id)
  return `geometry:${JSON.stringify(feature.geometry)}`
}

/**
 * Turns the features near a click into selections, one per feature: points first, then lines, then
 * areas, each kind in the order the map returned them (top-most first). A feature drawn by several
 * style layers, or split across map tiles, is listed once.
 */
function collectFeatureCandidates(
  features: readonly MapGeoJSONFeature[],
  groups: readonly { readonly logicalLayerId: string; readonly selectableLayerIds: readonly string[] }[],
  anchor: readonly [longitude: number, latitude: number],
): FeatureSelectionV1[] {
  const seen = new Set<string>()
  const candidates: { selection: FeatureSelectionV1; priority: number; order: number }[] = []

  for (const feature of features) {
    const group = groups.find((candidate) => candidate.selectableLayerIds.includes(feature.layer.id))
    if (!group) continue
    const featureId = getFeatureId(feature)
    const properties = feature.properties ?? {}
    // Features of a plain GeoJSON source may all report the same id, so their properties tell them apart.
    const key = JSON.stringify([group.logicalLayerId, feature.id ?? null, properties])
    if (seen.has(key)) continue
    seen.add(key)
    candidates.push({
      selection: {
        layerId: group.logicalLayerId, featureId, properties, geometry: feature.geometry,
        anchor: nearestPosition(feature.geometry, anchor) ?? anchor,
      },
      priority: getFeatureGeometryPriority(feature),
      order: candidates.length,
    })
  }

  return candidates
    .sort((left, right) => left.priority - right.priority || left.order - right.order)
    .map(({ selection }) => selection)
}

function isGeometry(value: unknown): value is Geometry {
  return !!value && typeof value === 'object' && typeof (value as { type?: unknown }).type === 'string'
}

function getFeatureGeometryPriority(feature: MapGeoJSONFeature): number {
  switch (feature.geometry.type) {
    case 'Point':
    case 'MultiPoint':
      return 0
    case 'LineString':
    case 'MultiLineString':
      return 1
    case 'Polygon':
    case 'MultiPolygon':
      return 2
    default:
      return 3
  }
}

function projectFeatureAnchor(
  map: MapLibreMap,
  anchor: readonly [longitude: number, latitude: number],
): FeatureScreenPositionV1 {
  const point = map.project([anchor[0], anchor[1]])
  const width = map.getCanvas().clientWidth
  if (width > 0 && (point.x < 0 || point.x > width)) {
    // Moving the map can bring another copy of the world into view.
    const copy = anchor[0] + 360 * Math.round((map.getCenter().lng - anchor[0]) / 360)
    if (copy !== anchor[0]) {
      const visible = map.project([copy, anchor[1]])
      return { x: visible.x, y: visible.y }
    }
  }
  return { x: point.x, y: point.y }
}

function sameFeatureComposition(
  left: readonly { readonly id: string }[],
  right: readonly { readonly id: string }[],
): boolean {
  return left.length === right.length && left.every((feature, index) => feature.id === right[index]?.id)
}

function zoomToFeature(map: MapLibreMap, selection: FeatureSelectionV1, pointZoom?: number): void {
  const bounds = getGeometryBounds(selection.geometry)
  if (!bounds) return

  const duration = prefersReducedMotion() ? 0 : 350
  if (bounds[0][0] === bounds[1][0] && bounds[0][1] === bounds[1][1]) {
    map.easeTo({
      center: [bounds[0][0], bounds[0][1]],
      zoom: Math.min(map.getMaxZoom(), (pointZoom ?? Math.max(map.getZoom(), 14))),
      duration,
    })
    return
  }

  map.fitBounds(bounds, {
    padding: 64,
    maxZoom: 16,
    duration,
  })
}

function getGeometryBounds(
  geometry: unknown,
): [[number, number], [number, number]] | undefined {
  if (!geometry || typeof geometry !== 'object') return undefined
  const coordinates = (geometry as { coordinates?: unknown }).coordinates
  const points: [number, number][] = []
  collectCoordinatePairs(coordinates, points)
  if (points.length === 0) return undefined

  const longitudes = points.map(([longitude]) => longitude)
  const latitudes = points.map(([, latitude]) => latitude)
  return [
    [Math.min(...longitudes), Math.min(...latitudes)],
    [Math.max(...longitudes), Math.max(...latitudes)],
  ]
}

function collectCoordinatePairs(value: unknown, points: [number, number][]): void {
  if (!Array.isArray(value)) return
  if (
    value.length >= 2 &&
    typeof value[0] === 'number' &&
    typeof value[1] === 'number' &&
    Number.isFinite(value[0]) &&
    Number.isFinite(value[1])
  ) {
    points.push([value[0], value[1]])
    return
  }
  for (const child of value) collectCoordinatePairs(child, points)
}

// Feature symbols are rasterized at this size in device pixels and added with
// this pixel ratio, so a symbol is 32 CSS pixels wide, like the fallback circle.
const FEATURE_SYMBOL_SIZE = 64
const FEATURE_SYMBOL_PIXEL_RATIO = 2

async function loadFeatureImages(
  map: MapLibreMap,
  images: readonly FeatureImageAssetV1[],
  onWarning: (warning: MapWarning) => void,
  loadingImages: Set<string>,
): Promise<void> {
  await Promise.all(
    images.map(async (image) => {
      if (map.hasImage(image.name) || loadingImages.has(image.name)) return
      loadingImages.add(image.name)
      try {
        if (isSvgUrl(image.url)) {
          const rasterized = await rasterizeSvg(image.url)
          if (!map.hasImage(image.name)) {
            map.addImage(image.name, rasterized, { pixelRatio: FEATURE_SYMBOL_PIXEL_RATIO })
          }
        } else {
          const loadedImage = await map.loadImage(image.url)
          if (!map.hasImage(image.name)) map.addImage(image.name, loadedImage.data)
        }
      } catch {
        if (!map.hasImage(image.name)) {
          map.addImage(image.name, createFallbackImage(image.fallback), {
            pixelRatio: FEATURE_SYMBOL_PIXEL_RATIO,
          })
        }
        onWarning({
          kind: 'featureSymbols',
          message: `Feature symbol "${image.name}" could not be loaded; using its fallback.`,
        })
      } finally {
        loadingImages.delete(image.name)
      }
    }),
  )
}

/**
 * MapLibre decodes images with createImageBitmap, which cannot read SVG.
 * SVG symbols are therefore decoded by the browser's image element and drawn
 * onto a canvas first.
 */
export function isSvgUrl(url: string): boolean {
  if (/^data:image\/svg\+xml[;,]/i.test(url)) return true
  const path = url.split(/[?#]/, 1)[0] ?? ''
  return path.toLowerCase().endsWith('.svg')
}

async function rasterizeSvg(url: string): Promise<ImageData> {
  const image = new Image()
  image.crossOrigin = 'anonymous'
  image.decoding = 'async'
  image.src = url
  await image.decode()

  // Keep the symbol's aspect ratio inside a FEATURE_SYMBOL_SIZE square.
  const naturalWidth = image.naturalWidth || FEATURE_SYMBOL_SIZE
  const naturalHeight = image.naturalHeight || FEATURE_SYMBOL_SIZE
  const scale = FEATURE_SYMBOL_SIZE / Math.max(naturalWidth, naturalHeight)
  const width = Math.max(1, Math.round(naturalWidth * scale))
  const height = Math.max(1, Math.round(naturalHeight * scale))

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas 2D context is unavailable')
  context.drawImage(image, 0, 0, width, height)
  return context.getImageData(0, 0, width, height)
}

function createFallbackImage(style: {
  readonly color: string
  readonly radius: number
  readonly strokeColor?: string
  readonly strokeWidth?: number
}): ImageData {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas 2D context is unavailable')

  const scale = 2
  context.beginPath()
  context.arc(size / 2, size / 2, Math.min(style.radius * scale, size / 2 - 2), 0, Math.PI * 2)
  context.fillStyle = style.color
  context.fill()
  if (style.strokeColor && style.strokeWidth) {
    context.strokeStyle = style.strokeColor
    context.lineWidth = style.strokeWidth * scale
    context.stroke()
  }
  return context.getImageData(0, 0, size, size)
}

function readCamera(map: MapLibreMap): ViewportCamera {
  const center = map.getCenter()
  return {
    center: [center.lng, center.lat],
    zoom: map.getZoom(),
    bearing: map.getBearing(),
    pitch: map.getPitch(),
  }
}

function setStylePreservingCamera(
  map: MapLibreMap,
  style: StyleSpecification,
): void {
  const camera = readCamera(map)
  map.setStyle(style)
  map.jumpTo(camera)
}

function applyOpacityChanges(
  map: MapLibreMap,
  previous: RenderedLayerComposition,
  next: RenderedLayerComposition,
): void {
  const previousLayersById = new Map(previous.layers.map((layer) => [layer.id, layer]))

  for (const layer of next.layers) {
    if (!supportsLayerOpacity(layer)) continue
    const previousLayer = previousLayersById.get(layer.id)
    if (!previousLayer) continue

    const previousOpacity = getEffectiveLayerOpacity(previous, previousLayer)
    const nextOpacity = getEffectiveLayerOpacity(next, layer)
    if (previousOpacity === nextOpacity || nextOpacity === undefined) continue
    map.setPaintProperty(layer.id, 'raster-opacity', nextOpacity)
  }
}

function moveLayersToOrder(map: MapLibreMap, layers: readonly MapLayerV2[]): void {
  for (let index = layers.length - 1; index >= 0; index -= 1) {
    map.moveLayer(layers[index]!.id, layers[index + 1]?.id ?? POLAR_NO_DATA_FILL_LAYER_ID)
  }
}

function sameLayerSet(left: readonly MapLayerV2[], right: readonly MapLayerV2[]): boolean {
  if (left.length !== right.length) return false
  const leftIds = new Set(left.map((layer) => layer.id))
  return right.every((layer) => leftIds.has(layer.id))
}

function sameLayerOrder(left: readonly MapLayerV2[], right: readonly MapLayerV2[]): boolean {
  return left.length === right.length && left.every((layer, index) => layer.id === right[index]?.id)
}

function applyCameraForProjection(
  map: MapLibreMap,
  camera: ViewportCamera,
  projection: MapProjection,
): ViewportCamera {
  const targetCamera: ViewportCamera = {
    ...camera,
    center: [
      camera.center[0],
      projection === 'mercator'
        ? Math.max(-85, Math.min(85, camera.center[1]))
        : camera.center[1],
    ],
  }

  map.jumpTo(targetCamera)
  if (projection !== 'mercator') return readCamera(map)

  const centerZoom = findMinimumMercatorZoom(map, targetCamera, targetCamera.center)
  const navigationZoom = findMinimumMercatorZoom(map, targetCamera, [
    targetCamera.center[0],
    MERCATOR_NAVIGATION_LATITUDE,
  ])
  map.jumpTo({ ...targetCamera, zoom: Math.max(targetCamera.zoom, centerZoom, navigationZoom) })
  return readCamera(map)
}

function findMinimumMercatorZoom(
  map: MapLibreMap,
  camera: ViewportCamera,
  center: [longitude: number, latitude: number],
): number {
  map.jumpTo({ ...camera, center })
  if (hasExpectedCenter(map, center)) return camera.zoom

  let invalidZoom = camera.zoom
  let validZoom = map.getMaxZoom()
  map.jumpTo({ ...camera, center, zoom: validZoom })
  if (!hasExpectedCenter(map, center)) return validZoom

  for (let iteration = 0; iteration < 16; iteration += 1) {
    const candidateZoom = (invalidZoom + validZoom) / 2
    map.jumpTo({ ...camera, center, zoom: candidateZoom })

    if (hasExpectedCenter(map, center)) validZoom = candidateZoom
    else invalidZoom = candidateZoom
  }

  return validZoom
}

function hasExpectedCenter(
  map: MapLibreMap,
  expectedCenter: readonly [longitude: number, latitude: number],
): boolean {
  const actualCenter = map.getCenter()
  return (
    Math.abs(actualCenter.lng - expectedCenter[0]) < 0.000001 &&
    Math.abs(actualCenter.lat - expectedCenter[1]) < 0.000001
  )
}
