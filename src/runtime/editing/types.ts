import type {
  Feature, FeatureCollection, Geometry, LineString, MultiLineString, MultiPoint, MultiPolygon, Point, Polygon,
} from 'geojson'
import type { FeatureGeometryClassV1, FeaturePropertyValueV1, GeoJsonSourceV1 } from '../types'

export type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject
export interface JsonObject {
  [key: string]: JsonValue
}

export type EditableFeature = Feature<Geometry | null, JsonObject | null>
export type EditableCollection = FeatureCollection<Geometry | null, JsonObject | null>
export type PointFeature = Feature<Point, JsonObject | null>
/** The geometries the editor reads. Only points, single lines and areas without holes can change shape. */
export type EditableGeometry = Point | LineString | Polygon | MultiPoint | MultiLineString | MultiPolygon
export type GeometryFeature = Feature<EditableGeometry, JsonObject | null>

interface EditTarget {
  readonly sourceId: string
  readonly layerId: string
}

export type EditRequest = EditTarget & {
  readonly requestId: string
  readonly metadata: Readonly<JsonObject>
} & (
  | { readonly operation: 'create'; readonly before: null; readonly after: GeometryFeature }
  | { readonly operation: 'update'; readonly before: GeometryFeature; readonly after: GeometryFeature }
  | { readonly operation: 'delete'; readonly before: GeometryFeature; readonly after: null }
)

export type EditResult =
  | { readonly status: 'applied'; readonly scope: 'local' | 'published'; readonly feature: GeometryFeature | null }
  | { readonly status: 'submitted'; readonly reference?: string }
  | { readonly status: 'rejected'; readonly message: string }

export type EditingEvent =
  | { readonly type: 'started'; readonly operation: EditRequest['operation'] }
  | { readonly type: 'finished'; readonly result: Exclude<EditResult, { status: 'rejected' }> | { status: 'cancelled' } }
  | { readonly type: 'failed'; readonly message: string }

/** A property value that gives a feature one of the layer's symbols or line and area styles. */
export interface EditingChoice {
  readonly property: string
  readonly value: FeaturePropertyValueV1
  /** The legend label in the map's language, or the value when the legend has none. */
  readonly label: string
  /** The symbol image URL for icon rules. */
  readonly image?: string
  /** The circle, line or area color, or the fallback color of an icon rule. */
  readonly color?: string
}

export interface EditingFormBinding {
  readonly operation: 'create' | 'update'
  readonly layerId: string
  readonly featureId: string | number | undefined
  /** Whether the feature is a point, a line or an area. */
  readonly geometryType: FeatureGeometryClassV1
  getProperties(): Readonly<JsonObject>
  setProperty(key: string, value: JsonValue | undefined): void
  setMetadata(key: string, value: JsonValue | undefined): void
  /** Lists the values from the layer's style rules, so a form can offer them instead of free text. */
  getChoices(): readonly EditingChoice[]
}

export interface MountedEditingForm {
  validate?(): boolean
  dispose(): void
}

export interface EditingIntegration {
  readonly intent: 'local' | 'proposal' | 'direct'
  /** Opt into feature-popup and add-button entry points for authenticated direct editing. */
  readonly contextual?: boolean
  loadSourceData?(source: GeoJsonSourceV1, signal: AbortSignal): Promise<EditableCollection | undefined>
  initialProperties?(target: EditTarget & { readonly geometryType: FeatureGeometryClassV1 }): JsonObject
  mountForm?(container: HTMLElement, binding: EditingFormBinding): MountedEditingForm
  submit(request: EditRequest, signal: AbortSignal): Promise<EditResult>
}

export interface MapEditing {
  subscribe(listener: (event: EditingEvent) => void): () => void
  /** Resets the count of local changes shown in the edit bar, for example after the host exported them. */
  markChangesSaved(): void
}
