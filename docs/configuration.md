# Configuration

CartoFile keeps map content separate from presentation and instance
state. A map definition declares the available base maps and overlays. An
optional feature definition declares GeoJSON thematic layers, symbology,
legends, and safe popup blocks. A presentation profile chooses the initial
view, the single-map or swipe presentation, and the initial visible layer
state.

## HTML Adapter

An embedded map references its resources with data attributes:

```html
<div
  class="cartofile"
  data-map-definition="./config/maps/map-definition.json"
  data-map-profile="./config/profiles/swipe-mercator.json"
  data-feature-definition="./config/features/feature-definition.json"
  aria-label="Interactive map with terrain swipe comparison"
></div>
```

The embedded adapter initializes each `.cartofile` independently. A missing or
invalid resource affects only its own container. Attribute URLs are resolved
against the host document URL.

The equivalent programmatic boundary is
`createMap(container, { mapDefinition, profile, featureDefinition })`. Locale is selected from
profile when it defines `locale`; otherwise the runtime uses the browser's
preferred language and falls back to English. There is no separate locale HTML
attribute or `createMap` option.

## Map Definition V2

Map definitions conform to `public/schemas/map-definition.v2.schema.json`.
Version 2 supports `raster-xyz`, `raster-wms`, `raster-wmts`, and DEM-backed
`hillshade` layers:

```json
{
  "$schema": "../../schemas/map-definition.v2.schema.json",
  "schemaVersion": 2,
  "id": "base-overlay",
  "defaultBase": "osm-standard",
  "layers": [
    {
      "id": "osm-standard",
      "title": {
        "en": "OpenStreetMap",
        "cs": "OpenStreetMap"
      },
      "role": "base",
      "type": "raster-xyz",
      "tiles": ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      "attribution": "© OpenStreetMap contributors"
    },
    {
      "id": "terrain-hillshade",
      "title": "Terrain shading",
      "role": "overlay",
      "type": "hillshade",
      "tiles": ["https://example.test/dem/{z}/{x}/{y}.png"],
      "encoding": "terrarium",
      "attribution": "Elevation provider"
    }
  ]
}
```

- Layer IDs are unique lowercase identifiers.
- Layer titles may be plain strings, which are English shorthand, or localized
  objects with a required `en` value and optional BCP 47 locale keys such as
  `cs` or `de`.
- Localized text resolves by exact locale, base language, then English. Missing
  translations do not prevent the map from starting.
- Every definition contains at least one base layer.
- `defaultBase`, when present, must reference a base layer.
- `base` and `overlay` are application roles, not geographic coverage claims.
- A layer definition may share a tile URL with another definition. IDs and
  rendering settings remain independent and are never merged by URL.
- `raster-xyz` displays finished raster tile pixels directly.
- `raster-wms` displays Web Map Service images through MapLibre's raster source.
- `raster-wmts` displays Web Map Tile Service images through MapLibre's raster
  source.
- `hillshade` consumes Terrarium or Mapbox encoded elevation tiles and can be
  configured as either a base or an overlay.
- DEM hillshade does not receive an automatic opaque background. Transparent
  or empty areas when used as a base are an authoring result.
- Tile templates contain `{z}`, `{x}`, and `{y}`. Relative templates resolve
  against the map-definition URL.
- Supported tile sizes are 256 and 512 pixels; supported schemes are `xyz`
  and `tms`.
- Raster rendering supports opacity, saturation, and contrast.
- Hillshade supports encoding, color, illumination, and exaggeration settings.
- Attribution is required and displayed as configured plain text; it is not
  localized by the runtime. The attribution line starts with a link to the
  CartoFile project, followed by the providers of the displayed layers.
- Unknown properties and invalid bounds, zoom ranges, or tile templates are
  rejected.

The runtime does not infer or validate global coverage from URLs, bounds,
transparency, or layer type. Source suitability remains an author/provider
responsibility.

### WMS and WMTS

WMS and WMTS layers use complete HTTP(S) tile URL templates. The runtime does
not call `GetCapabilities` or construct service requests from arbitrary
parameters.

A WMS template must use MapLibre's Web Mercator bounding-box placeholder and
must request an image whose dimensions match `tileSize`:

```json
{
  "id": "topography-wms",
  "title": "Topography WMS",
  "role": "overlay",
  "type": "raster-wms",
  "tiles": [
    "https://example.test/wms?service=WMS&request=GetMap&version=1.1.1&layers=topography&styles=&format=image/png&transparent=true&srs=EPSG:3857&width=256&height=256&bbox={bbox-epsg-3857}"
  ],
  "tileSize": 256,
  "attribution": "Example WMS provider"
}
```

The initial WMS contract supports EPSG:3857 templates using
`{bbox-epsg-3857}`. WMS 1.1.1 and 1.3.0 may be used when the service accepts
the corresponding `SRS` or `CRS` parameter. Other coordinate reference systems
and axis-order transformations are not performed by the runtime.

A WMTS template must map directly to MapLibre's zoom, column, and row
placeholders. KVP and REST-style URLs are both allowed when the service uses a
Web Mercator matrix set compatible with that mapping:

```json
{
  "id": "imagery-wmts",
  "title": "Imagery WMTS",
  "role": "base",
  "type": "raster-wmts",
  "tiles": [
    "https://example.test/wmts?service=WMTS&request=GetTile&version=1.0.0&layer=imagery&style=default&tilematrixset=GoogleMapsCompatible&format=image/jpeg&tilematrix={z}&tilerow={y}&tilecol={x}"
  ],
  "tileSize": 256,
  "attribution": "Example WMTS provider"
}
```

WMTS matrix sets with non-direct zoom mapping, unusual origins, or custom
coordinate systems are not inferred. Services must provide CORS-enabled image
requests when used from an embedded or standalone browser map. Authentication,
token injection, time dimensions, and elevation dimensions are outside this
contract.

## Feature Definition V2

Feature definitions conform to `public/schemas/feature-definition.v2.schema.json`
and are loaded separately from raster map definitions. A source points to a
GeoJSON `FeatureCollection`; source, icon, and popup-template URLs are resolved
against the final feature-definition resource URL and must use HTTP(S).

- Feature layer IDs and style rule IDs are unique lowercase identifiers.
- A feature layer references one GeoJSON source and contains static rules for
  `Point`, `LineString`, or `Polygon` geometry classes.
- Supported styles are circles, lines, fills, and SVG-backed symbols. Every
  symbol rule includes a circle fallback used when the image cannot load.
- Property matching is declarative and does not execute JavaScript. Labels,
  zoom-dependent styling, clustering, and opacity are not part of v2.
- Legend entries reference style rules and may be localized.
- Each layer references a named popup template. Templates are stored in one
  sibling HTML-like bundle per feature-definition resource, using a restricted
  Vue-style syntax. Multiple layers may reference the same template when their
  property structures have the same meaning.
- Template text supports escaped property interpolation, localized values,
  headings, paragraphs, bold/emphasis, images, external links, conditions, and
  bounded repetition. Only approved elements, property paths, formatters, and
  URL bindings are accepted. Arbitrary expressions, event handlers, dynamic
  components, `v-html`, JavaScript, and feature-provided HTML are rejected.
- Static template classes are permitted; dynamic classes, inline styles, and
  arbitrary attributes are not. External links use `target="_blank"` with
  `rel="noopener noreferrer"`.
- Feature layers render above raster layers. Profiles own initial global
  visibility and feature order, while swipe sides may independently select
  which globally active feature layers they show.
- A click or tap selects one feature globally. Single and swipe presentations
  expose one shared popup with Close and Zoom-to-feature actions.
- Feature hit testing uses an 8 CSS-pixel tolerance around the activation point.
  When overlapping candidates match, point geometries take precedence over line
  geometries, which take precedence over polygon geometries; candidates within
  the same geometry class retain MapLibre's rendered-layer order.

The checked-in example uses
`public/config/features/feature-definition.json`,
`public/config/data/world.geojson` (derived from Natural Earth public-domain
data), a local SVG symbol, and `public/config/features/popup-templates.html`.

## Presentation Profile V2

Profiles conform to `public/schemas/presentation-profile.v2.schema.json`.

A single-map profile separates presentation from initial state:

```json
{
  "$schema": "../../schemas/presentation-profile.v2.schema.json",
  "schemaVersion": 2,
  "id": "single-standalone",
  "interactionMode": "direct",
  "clickTolerance": 8,
  "projectionSwitcher": true,
  "initialView": {
    "center": [10, 25],
    "zoom": 1.6,
    "projection": "mercator"
  },
  "mapPresentation": {
    "type": "single"
  },
  "initialMapState": {
    "base": "osm-standard",
    "overlays": ["terrain-hillshade"]
  },
  "initialFeatureState": {
    "visible": ["world-places"]
  }
}
```

An optional swipe presentation assigns overlays to panes while sharing the
current base:

```json
{
  "mapPresentation": {
    "type": "swipe",
    "left": {
      "label": {
        "en": "Terrain shading",
        "cs": "Stínování terénu"
      },
      "overlays": ["terrain-hillshade"],
      "featureLayers": ["world-places"]
    },
    "right": {
      "label": {
        "en": "Base map",
        "cs": "Základní mapa"
      },
      "overlays": [],
      "featureLayers": ["world-lines"]
    }
  },
  "initialMapState": {
    "base": "osm-standard",
    "overlays": ["terrain-hillshade"]
  }
}
```

- `schemaVersion` must be `2`.
- `clickTolerance` is optional: how many screen pixels around a click or tap
  count as hitting a feature, as a whole number from `0` to `40`. The default
  is `8`. When more than one feature is within that distance, the map shows a
  list to choose from, both for popups and in feature editing.
- `initialMapState.base` overrides the map definition's `defaultBase`.
- `locale`, when present, is the requested profile locale and overrides browser
  language selection. An unavailable locale falls back to English.
- `initialMapState.overlays` may be empty and may contain any subset of
  overlay definitions.
- `initialFeatureState.visible` may be used only with a feature definition and
  identifies the globally visible feature layers.
- Initial overlay rendering order follows map-definition order. The layer list
  may change the order for the current map instance without mutating either
  configuration resource.
- Swipe side membership is a presentation filter over global overlay
  visibility. An inactive assigned overlay is not rendered.
- The same overlay may be assigned to both sides.
- Swipe feature membership is independent of overlay membership and may assign
  the same feature layer to both sides.
- Both swipe panes always use the shared current base.
- A base-map control replaces the current base; it never appends another base.
- XYZ, WMS, and WMTS overlays expose session opacity. Hillshade does not expose
  opacity because MapLibre has no generic hillshade opacity property.
- The layer list changes instance order, visibility, and supported opacity
  state; it does not mutate either resource.
- Runtime controls use one shared bundled locale catalog; UI translations are
  not repeated in map definitions or profiles.
- Runtime UI catalogs are maintained as JSON under
  `src/runtime/localization/locales/`. Vite loads the selected non-English
  catalog as a static asset chunk; adding or changing a catalog requires a new
  build and deployment.
- Base and overlay surfaces do not produce feature popups.

Unknown properties and invalid cross-resource layer references are rejected
before MapLibre starts. V1 resources are not silently reinterpreted by the v2
runtime.

## Projection

Mercator latitude is limited to approximately -85.051129 through 85.051129
degrees; globe latitude may reach either pole. The configured projection is the
initial state. When `projectionSwitcher` is enabled, the map includes `2D` and
`3D` controls and preserves the current geographic center while retaining a
useful zoom for each projection.

Globe support remains experimental. Ordinary Web Mercator raster tiles have no
imagery beyond approximately 85.0511 degrees north or south, so they cannot
provide cartographically correct polar imagery when wrapped on a globe.

When the globe projection is active, the runtime always displays opaque neutral
gray caps over the unsupported polar extent. A clear boundary marks the
approximately 85.05 degree Web Mercator limit, and the interface explains that
the area contains no basemap or raster-overlay data. This is fixed runtime
no-data symbology: it is not a configurable map layer, is not included in layer
controls or attribution, and does not prevent thematic GeoJSON features from
rendering above it. The mask is hidden in Mercator.
