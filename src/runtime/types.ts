import type { EditingIntegration, MapEditing } from './editing/types'

export type MapProjection = 'mercator' | 'globe'

export type LocaleTag = string

export interface LocalizedTextV2 {
  readonly en: string
  readonly [locale: string]: string
}

export type LocalizedTextValueV2 = string | LocalizedTextV2

export interface InitialView {
  center: readonly [longitude: number, latitude: number]
  zoom: number
  projection: MapProjection
}

export interface RasterRenderingV2 {
  opacity?: number
  saturation?: number
  contrast?: number
}

export interface HillshadeRenderingV2 {
  exaggeration?: number
  illuminationDirection?: number
  shadowColor?: string
  highlightColor?: string
  accentColor?: string
}

export type MapLayerRoleV2 = 'base' | 'overlay'

export interface TiledMapLayerV2 {
  id: string
  title: LocalizedTextValueV2
  role: MapLayerRoleV2
  tiles: readonly string[]
  tileSize?: 256 | 512
  minZoom?: number
  maxZoom?: number
  scheme?: 'xyz' | 'tms'
  bounds?: readonly [west: number, south: number, east: number, north: number]
  attribution: string
}

export interface RasterXyzLayerV2 extends TiledMapLayerV2 {
  type: 'raster-xyz'
  rendering?: RasterRenderingV2
}

export interface RasterWmsLayerV2 extends TiledMapLayerV2 {
  type: 'raster-wms'
  rendering?: RasterRenderingV2
}

export interface RasterWmtsLayerV2 extends TiledMapLayerV2 {
  type: 'raster-wmts'
  rendering?: RasterRenderingV2
}

export interface HillshadeLayerV2 extends TiledMapLayerV2 {
  type: 'hillshade'
  encoding: 'terrarium' | 'mapbox'
  rendering?: HillshadeRenderingV2
}

export type MapLayerV2 =
  | RasterXyzLayerV2
  | RasterWmsLayerV2
  | RasterWmtsLayerV2
  | HillshadeLayerV2

export type RasterMapLayerV2 = RasterXyzLayerV2 | RasterWmsLayerV2 | RasterWmtsLayerV2

export type ResolvedMapLayerV2 = MapLayerV2 & { readonly title: string }

export function supportsLayerOpacity(layer: MapLayerV2): layer is RasterMapLayerV2 {
  return layer.type === 'raster-xyz' || layer.type === 'raster-wms' || layer.type === 'raster-wmts'
}

export interface MapDefinitionV2 {
  $schema?: string
  schemaVersion: 2
  id: string
  defaultBase?: string
  layers: readonly MapLayerV2[]
}

export interface SwipeWidgetLeftV3 {
  label?: LocalizedTextValueV2
}

export interface SwipeWidgetRightV3 {
  label?: LocalizedTextValueV2
  base?: string
  overlays?: readonly string[]
  featureLayers?: readonly string[]
}

export type MeasurementTool = 'position' | 'distance' | 'area'
export interface SwipeLayerChoices {
  basemaps?: readonly string[]
  overlays?: readonly string[]
  featureLayers?: readonly string[]
}

export interface SwipeWidgetConfigV3 {
  enabled: boolean
  initiallyActive?: boolean
  initialPosition?: number
  selectableLayers?: SwipeLayerChoices
  allowLayerSelection?: boolean
  left?: SwipeWidgetLeftV3
  right?: SwipeWidgetRightV3
}

export interface WidgetsConfigV3 {
  search?: { photonEndpoint?: string; pointZoom?: number }
  measurement?: boolean | { tools: readonly MeasurementTool[] }
  graticule?: boolean | { initiallyVisible: boolean }
  swipe?: SwipeWidgetConfigV3
}

export interface InitialMapStateV2 {
  base?: string
  overlays: readonly string[]
}

export interface PresentationProfileV3 {
  $schema?: string
  schemaVersion: 3
  id: string
  locale?: LocaleTag
  interactionMode: 'direct' | 'cooperative'
  /** Pixels around a click or tap that count as hitting a feature. Defaults to 8. */
  clickTolerance?: number
  /** At or below this map width in CSS pixels, use compact layer controls and feature details. Defaults to 600. */
  compactBreakpoint?: number
  allowLayerReorder?: boolean
  desktopLayerControl?: 'groups' | 'button'
  projectionSwitcher: boolean
  initialView: InitialView
  initialMapState: InitialMapStateV2
  initialFeatureState?: InitialFeatureStateV1
  /** An optional styled feature to select at startup without changing the configured view. */
  initialFeature?: { layerId: string; id: string }
  widgets?: WidgetsConfigV3
  editing?: { readonly enabled: boolean; readonly featureLayers: readonly string[] }
}

export interface InitialFeatureStateV1 {
  visible: readonly string[]
}

export interface CreateMapOptions {
  mapDefinition: string | URL
  profile: string | URL
  featureDefinition?: string | URL
  editingIntegration?: EditingIntegration
  /** Optional trusted, host-provided CSS loaded only inside this map. */
  stylesheet?: string | URL
  /** Opt in one map per page to keeping its shareable view in the address bar. */
  syncUrl?: boolean
}

export type FeatureGeometryClassV1 = 'Point' | 'LineString' | 'Polygon'

export type FeaturePropertyValueV1 = string | number | boolean

export interface GeoJsonSourceV1 {
  id: string
  type: 'geojson'
  data: string
  attribution: string
}

export interface FeatureMatchV1 {
  property: string
  values: readonly FeaturePropertyValueV1[]
}

export interface FeatureCircleStyleV1 {
  type: 'circle'
  color: string
  radius: number
  strokeColor?: string
  strokeWidth?: number
}

export interface FeatureIconStyleV1 {
  type: 'icon'
  image: string
  size?: number
  anchor?: 'center' | 'top' | 'bottom' | 'left' | 'right'
  fallback: FeatureCircleStyleV1
}

export interface FeatureLineStyleV1 {
  type: 'line'
  color: string
  width: number
  dashArray?: readonly [number, number]
}

export interface FeatureFillStyleV1 {
  type: 'fill'
  color: string
  opacity?: number
  outlineColor?: string
  outlineWidth?: number
}

export type FeatureStyleV1 =
  | FeatureCircleStyleV1
  | FeatureIconStyleV1
  | FeatureLineStyleV1
  | FeatureFillStyleV1

export interface FeatureStyleRuleV1 {
  id: string
  geometry: FeatureGeometryClassV1
  match?: FeatureMatchV1
  style: FeatureStyleV1
}

export interface FeatureLegendEntryV1 {
  id: string
  label: LocalizedTextValueV2
  ruleId: string
  description?: LocalizedTextValueV2
}

export type FeaturePopupValueFormatV2 = 'text' | 'localized' | 'number'

export interface FeaturePopupValueV2 {
  field: string
  format: FeaturePopupValueFormatV2
}

export interface FeaturePopupTemplateV2 {
  id: string
  title: FeaturePopupValueV2
}

export interface FeaturePopupLabelV2 {
  id: string
  value: LocalizedTextValueV2
}

export type PopupTemplateElementTagV2 =
  | 'h2'
  | 'h3'
  | 'h4'
  | 'p'
  | 'div'
  | 'span'
  | 'strong'
  | 'em'
  | 'br'
  | 'ul'
  | 'ol'
  | 'li'

export type PopupTemplateValueExpressionV2 =
  | {
      readonly kind: 'path'
      readonly path: string
      readonly format: FeaturePopupValueFormatV2
    }
  | {
      readonly kind: 'label'
      readonly id: string
    }
  | {
      readonly kind: 'literal'
      readonly value: string
    }

export interface PopupTemplatePathExpressionV2 {
  readonly kind: 'path'
  readonly path: string
}

export interface PopupTemplateConditionV2 {
  readonly path: string
}

export interface PopupTemplateRepeatV2 {
  readonly item: string
  readonly path: string
  readonly format?: 'localized'
}

export type PopupTemplateTextPartV2 = string | PopupTemplateValueExpressionV2

export interface PopupTemplateTextNodeV2 {
  readonly type: 'text'
  readonly parts: readonly PopupTemplateTextPartV2[]
}

export interface PopupTemplateElementNodeV2 {
  readonly type: 'element'
  readonly tag: PopupTemplateElementTagV2 | 'a' | 'img'
  readonly className?: string
  readonly children: readonly PopupTemplateNodeV2[]
  readonly condition?: PopupTemplateConditionV2
  readonly repeat?: PopupTemplateRepeatV2
  readonly href?: PopupTemplatePathExpressionV2
  readonly src?: PopupTemplatePathExpressionV2
  readonly alt?: PopupTemplateValueExpressionV2
  readonly targetBlank?: boolean
}

export type PopupTemplateNodeV2 = PopupTemplateTextNodeV2 | PopupTemplateElementNodeV2

export interface CompiledPopupTemplateV2 {
  readonly id: string
  readonly title: FeaturePopupValueV2
  readonly labels: Readonly<Record<string, LocalizedTextValueV2>>
  readonly nodes: readonly PopupTemplateNodeV2[]
}

export interface FeatureLayerV2 {
  id: string
  title: LocalizedTextValueV2
  source: string
  styles: readonly FeatureStyleRuleV1[]
  legend: readonly FeatureLegendEntryV1[]
  popupTemplate: string
}

export interface FeatureDefinitionV2 {
  $schema?: string
  schemaVersion: 2
  id: string
  sources: readonly GeoJsonSourceV1[]
  popupTemplateBundle: string
  popupTemplates: readonly FeaturePopupTemplateV2[]
  popupLabels?: readonly FeaturePopupLabelV2[]
  layers: readonly FeatureLayerV2[]
}

export interface ResolvedFeatureLayerV2 extends Omit<FeatureLayerV2, 'source' | 'title' | 'legend' | 'popupTemplate'> {
  readonly title: string
  readonly localizedTitle: LocalizedTextValueV2
  readonly source: GeoJsonSourceV1
  readonly popup: CompiledPopupTemplateV2
  readonly legend: readonly (Omit<FeatureLegendEntryV1, 'label' | 'description'> & {
    readonly label: string
    readonly description?: string
    readonly localizedLabel: LocalizedTextValueV2
    readonly localizedDescription?: LocalizedTextValueV2
  })[]
}

export interface ResolvedFeatureDefinitionV2 {
  readonly definition: FeatureDefinitionV2
  readonly layers: readonly ResolvedFeatureLayerV2[]
}

export interface FeatureSelectionV1 {
  readonly layerId: string
  readonly featureId: string
  /** Stable identifier from the underlying GeoJSON, when available. */
  readonly linkId?: string
  readonly properties: Readonly<Record<string, unknown>>
  readonly geometry: unknown
  /** True once the geometry and linkId were read from the source data instead of a map tile. */
  readonly fromSource?: boolean
  readonly anchor: readonly [longitude: number, latitude: number]
}

export interface FeatureScreenPositionV1 {
  readonly x: number
  readonly y: number
}

export interface MapInstance {
  readonly ready: Promise<void>
  readonly editing?: MapEditing
  dispose(): void
}
