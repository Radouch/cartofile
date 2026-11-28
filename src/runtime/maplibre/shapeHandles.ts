import type { Map as MapLibreMap } from 'maplibre-gl'
import type { GeoJSONStoreFeatures, TerraDraw, TerraDrawMouseEvent } from 'terra-draw'

import type { Coordinates } from '../editing/featureData'
import { sameVertices, shapeGeometry, shapeVertices, type ShapeKind } from '../editing/geometry'

/** The line or area being edited, as the map should show it with its handles. */
export interface EditableShape {
  readonly kind: ShapeKind
  readonly vertices: readonly Coordinates[]
  readonly color?: string
  /** Bigger handles for fingers. */
  readonly touch?: boolean
  /** False while the map moves under a cross, so a finger that pans the map never grabs a vertex. */
  readonly interactive?: boolean
}

const FEATURE_ID = 'emc-edited-shape'
const PREFIX = 'emc-td'
const MODE: Record<ShapeKind, string> = { LineString: 'linestring', Polygon: 'polygon' }
const FALLBACK_COLOR = '#216869'

type TerraDrawModules = [typeof import('terra-draw'), typeof import('terra-draw-maplibre-gl-adapter')]
let terraDrawModules: Promise<TerraDrawModules> | undefined

/** Loads Terra Draw only when someone edits a line or an area, so maps that are only viewed stay smaller. */
function loadTerraDraw(): Promise<TerraDrawModules> {
  terraDrawModules ??= Promise.all([import('terra-draw'), import('terra-draw-maplibre-gl-adapter')])
  terraDrawModules.catch(() => { terraDrawModules = undefined })
  return terraDrawModules
}

/**
 * Draws one line or area with handles a person can drag: a square on each vertex and a small one between
 * vertices that adds a vertex when clicked. Terra Draw does the hit testing and dragging; the editor keeps the
 * vertices and gets each change through onChange, with final true when a drag, insertion or deletion ends.
 */
export function createShapeHandles(
  map: MapLibreMap,
  onChange: (vertices: Coordinates[], final: boolean) => void,
) {
  let draw: TerraDraw | undefined
  let shown: EditableShape | undefined
  let styleKey = ''
  let nextId = 0
  let modules: TerraDrawModules | undefined
  let disposed = false
  /** True while a drag starts, so a vertex inserted for it becomes one step together with the drag. */
  let dragStarting = false

  function readVertices(): Coordinates[] | undefined {
    const feature = draw?.getSnapshotFeature(FEATURE_ID)
    const geometry = feature?.geometry
    if (geometry?.type !== 'LineString' && geometry?.type !== 'Polygon') return undefined
    return shapeVertices(geometry)
  }

  function create(shape: EditableShape, [{ TerraDraw, TerraDrawLineStringMode, TerraDrawPolygonMode, TerraDrawSelectMode },
    { TerraDrawMapLibreGLAdapter }]: TerraDrawModules) {
    const color = /^#[0-9a-f]{6}$/i.test(shape.color ?? '') ? shape.color as `#${string}` : FALLBACK_COLOR
    const handle = shape.touch ? 9 : 6
    /**
     * Terra Draw starts every drag on the closest vertex within reach, even when the handle between two vertices is
     * nearer. On a phone, where the reach is wider, that hid the handles of short segments. A drag that starts nearer
     * the in-between handle first inserts the vertex there, as a click would, and then drags that new vertex.
     */
    class NearestHandleSelectMode extends TerraDrawSelectMode {
      override onDragStart(event: TerraDrawMouseEvent, setMapDraggability: (enabled: boolean) => void) {
        dragStarting = true
        try {
          this.onClick({ ...event, button: 'left', isContextMenu: false })
          super.onDragStart(event, setMapDraggability)
        } finally {
          dragStarting = false
        }
      }
    }
    const instance = new TerraDraw({
      adapter: new TerraDrawMapLibreGLAdapter({ map, prefixId: PREFIX, coordinatePrecision: 9 }),
      // Terra Draw also needs IDs for its own handles, so each one gets a new number.
      idStrategy: { isValidId: (id) => typeof id === 'string' && id.length > 0, getId: () => 'emc-handle-' + (nextId += 1) },
      modes: [
        new NearestHandleSelectMode({
          pointerDistance: shape.touch ? 28 : 16,
          allowManualSelection: false,
          allowManualDeselection: false,
          keyEvents: null,
          flags: Object.fromEntries(Object.values(MODE).map((mode) => [mode, {
            feature: {
              draggable: false,
              selfIntersectable: false,
              coordinates: shape.interactive === false
                ? { midpoints: false, draggable: false, deletable: false }
                : { midpoints: { draggable: true }, draggable: true, deletable: true },
            },
          }])),
          styles: {
            selectedLineStringColor: color,
            selectedLineStringWidth: 4,
            selectedPolygonColor: color,
            selectedPolygonFillOpacity: 0.18,
            selectedPolygonOutlineColor: color,
            selectedPolygonOutlineWidth: 3,
            selectionPointColor: '#ffffff',
            selectionPointWidth: handle,
            selectionPointOutlineColor: '#17231f',
            selectionPointOutlineWidth: 2,
            midPointColor: '#ffffff',
            midPointWidth: handle - 2,
            midPointOutlineColor: color,
            midPointOutlineWidth: 2,
            midPointOpacity: 0.9,
          },
        }),
        new TerraDrawLineStringMode({ styles: { lineStringColor: color, lineStringWidth: 4 } }),
        new TerraDrawPolygonMode({ styles: { fillColor: color, fillOpacity: 0.18, outlineColor: color, outlineWidth: 3 } }),
      ],
    })
    instance.on('change', (ids, type, context) => {
      // Selecting the feature changes only its properties, and changes made through the API come from the editor itself.
      if (instance !== draw || type !== 'update' || !ids.includes(FEATURE_ID) ||
          context?.target === 'properties' || context && 'origin' in context) return
      const vertices = readVertices()
      if (vertices) onChange(vertices, false)
    })
    instance.on('finish', (id) => {
      if (instance !== draw || id !== FEATURE_ID) return
      const vertices = readVertices()
      if (vertices) onChange(vertices, !dragStarting)
    })
    instance.start()
    instance.setMode('select')
    return instance
  }

  function add(shape: EditableShape) {
    if (!draw) return
    const feature = {
      id: FEATURE_ID,
      type: 'Feature',
      properties: { mode: MODE[shape.kind] },
      geometry: shapeGeometry(shape.kind, shape.vertices),
    } as GeoJSONStoreFeatures
    const [validation] = draw.addFeatures([feature])
    if (validation?.valid) draw.selectFeature(FEATURE_ID)
  }

  function stop() {
    const instance = draw
    draw = undefined
    if (!instance) return
    try {
      instance.stop()
    } catch {
      // A map whose style was replaced has already lost the handle layers.
    }
  }

  /** Shows the shape with handles, or removes them when shape is undefined. */
  function update(shape: EditableShape | undefined) {
    if (!shape || shape.vertices.length < (shape.kind === 'Polygon' ? 3 : 2)) {
      stop()
      shown = undefined
      return
    }
    const key = JSON.stringify([shape.kind, shape.color, shape.touch, shape.interactive])
    if (draw && (key !== styleKey || !map.getSource(PREFIX + '-point'))) stop()
    if (!draw) {
      if (!modules) {
        shown = shape
        void loadTerraDraw().then((loaded) => {
          modules = loaded
          if (!disposed && shown && !draw) update(shown)
        }, (error: unknown) => console.error('The line and area editing tools could not be loaded.', error))
        return
      }
      if (!map.isStyleLoaded()) {
        shown = shape
        map.once('idle', () => {
          if (shown === shape && !draw) update(shape)
        })
        return
      }
      styleKey = key
      draw = create(shape, modules)
      add(shape)
    } else if (!sameVertices(readVertices() ?? [], shape.vertices)) {
      // Terra Draw keeps more decimals while dragging. The editor's rounded copy only replaces it when they differ.
      const current = readVertices()
      const rounded = current?.map(([lng, lat]) => [Number(lng.toFixed(5)), Number(lat.toFixed(5))] as Coordinates)
      if (!rounded || !sameVertices(rounded, shape.vertices)) {
        if (draw.hasFeature(FEATURE_ID)) draw.updateFeatureGeometry(FEATURE_ID, shapeGeometry(shape.kind, shape.vertices))
        else add(shape)
        draw.selectFeature(FEATURE_ID)
      }
    }
    shown = shape
  }

  /** Brings the handles back after the map's style was replaced, which removes their layers. */
  function restore() {
    if (shown && draw && !map.getSource(PREFIX + '-point')) {
      const shape = shown
      stop()
      update(shape)
    }
  }

  return {
    update,
    restore,
    dispose: () => {
      disposed = true
      stop()
      shown = undefined
    },
  }
}
