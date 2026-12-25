# Configuration

CartoFile keeps map content separate from presentation and instance
state. A map definition declares the available base maps and overlays. An
optional feature definition declares GeoJSON thematic layers, symbology,
legends, and safe popup blocks. A presentation profile chooses the initial
view, the initial visible layer state, and optional interactive widgets such as
the swipe comparison widget.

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
  visibility and feature order, and the swipe widget may independently select
  feature layers for its right pane.
- A click or tap selects one feature globally. Single and active swipe views
  expose one shared popup with Close and Zoom-to-feature actions. The popup is
  anchored to the feature itself and stays next to it after zooming.
- A repeated popup block shows every item of its list; the popup scrolls when
  the content is long.
- Feature hit testing uses an 8 CSS-pixel tolerance around the activation point.
  When overlapping candidates match, point geometries take precedence over line
  geometries, which take precedence over polygon geometries; candidates within
  the same geometry class retain MapLibre's rendered-layer order.

The checked-in example uses
`public/config/features/feature-definition.json`,
`public/config/data/world.geojson` (derived from Natural Earth public-domain
data), a local SVG symbol, and `public/config/features/popup-templates.html`.

## Presentation Profile V3

Profiles conform to `public/schemas/presentation-profile.v3.schema.json`.

A profile separates initial view and layer state from optional widgets:

```json
{
  "$schema": "../../schemas/presentation-profile.v3.schema.json",
  "schemaVersion": 3,
  "id": "single-standalone",
  "interactionMode": "direct",
  "clickTolerance": 8,
  "projectionSwitcher": true,
  "initialView": {
    "center": [10, 25],
    "zoom": 1.6,
    "projection": "mercator"
  },
  "initialMapState": {
    "base": "osm-standard",
    "overlays": ["terrain-hillshade"]
  },
  "initialFeatureState": {
    "visible": ["world-places"]
  },
  "widgets": {
    "swipe": {
      "enabled": true,
      "initiallyActive": false,
      "allowLayerSelection": true
    }
  }
}
```

The `widgets` object hosts optional interactive widgets. The `swipe` widget
adds a vertical swipe comparison control next to the 2D/3D switcher and may
start active with pre-configured right-pane layers:

```json
{
  "initialMapState": {
    "base": "osm-standard",
    "overlays": ["terrain-hillshade"]
  },
  "initialFeatureState": {
    "visible": ["world-places"]
  },
  "widgets": {
    "swipe": {
      "enabled": true,
      "initiallyActive": true,
      "initialPosition": 50,
      "allowLayerSelection": true,
      "left": {
        "label": {
          "en": "Terrain shading",
          "cs": "Stínování terénu"
        }
      },
      "right": {
        "label": {
          "en": "NASA Blue Marble",
          "cs": "NASA Blue Marble"
        },
        "base": "nasa-blue-marble",
        "overlays": [],
        "featureLayers": ["world-lines"]
      }
    }
  }
}
```

- `schemaVersion` must be `3`.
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
  identifies the initially visible feature layers.
- Initial overlay rendering order follows map-definition order. The layer list
  may change the order for the current map instance without mutating either
  configuration resource.
- `allowLayerReorder` is a top-level boolean. Its default is `true`. With two or more
  layers in a group, **Reorder** reveals the move buttons. Set it to `false` to
  keep the configured stacking order while still allowing visibility changes.
- `widgets.swipe.enabled` enables the Compare button in the bottom-left corner.
- `widgets.swipe.initiallyActive` (default `false`) starts the map with swipe
  comparison active. It cannot be `true` when `enabled` is `false`.
- `widgets.swipe.initialPosition` (default `50`) sets the initial vertical
  divider position as a percentage from `0` to `100`.
- `widgets.swipe.allowLayerSelection` (default `true`) lets readers choose
  basemaps, overlays, and feature layers for each side in the swipe panel. When
  `false`, the Compare button toggles comparison on and off using the configured
  layers.
- The left swipe pane mirrors the main map's basemap, overlays, and feature
  layers (synced with the layer panel).
- The right swipe pane maintains its own basemap, overlay, and feature layer
  selections independently of the main layer panel—layers selected for the right
  pane render immediately without also needing to be enabled on the left. When
  omitted, `right.base` defaults to the initial base layer and `right.overlays`
  and `right.featureLayers` default to empty lists.
- `widgets.swipe.left.label` and `widgets.swipe.right.label` are optional
  localized captions. Each appears beside the divider only when supplied and
  stays fixed when layers change. For an unlabeled side, screen readers use
  the localized "Left" or "Right".
- A base-map control replaces the active base for that side; it never appends
  another base.
- XYZ, WMS, and WMTS overlays expose session opacity. Hillshade does not expose
  opacity because MapLibre has no generic hillshade opacity property. Global
  overlay order, feature layer order, and overlay opacity apply to both swipe
  panes.
- The layer list and swipe widget change instance state only; they do not mutate
  any configuration resource.
- `editing` may be enabled alongside `widgets.swipe`.
- Runtime controls use one shared bundled locale catalog; UI translations are
  not repeated in map definitions or profiles.
- Runtime UI catalogs are maintained as JSON under
  `src/runtime/localization/locales/`. Vite loads the selected non-English
  catalog as a static asset chunk; adding or changing a catalog requires a new
  build and deployment.
- Base and overlay surfaces do not produce feature popups.

Unknown properties and invalid cross-resource layer references are rejected
before MapLibre starts. Outdated profile schemas (v1 and v2) are not silently
reinterpreted by the v3 runtime.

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

### Measurement tools

Set `"measurement": true` inside the presentation profile's `widgets` object to enable Position, Distance and Area. The standalone example enables them. Position accepts decimal degrees or degrees, minutes and seconds. Distance and area use spherical measurements and offer metric, statute and nautical units. A route shows the length of each segment and follows the mouse with the current distance until a double click or Enter finishes it; its segments are drawn as great circles, the shortest paths on the sphere. The sides of an area are straight on the Mercator map and show no lengths. Each map keeps its own temporary measurement.

### Search

Set `widgets.search` to `{}` to search configured feature layers, including hidden layers and features outside the current view. With multiple feature layers, the search panel offers an optional layer filter; it searches all layers by default. Selecting a result turns on its layer and opens its popup. To enable geographic search, set `widgets.search.photonEndpoint` to a Photon search endpoint. Only an explicit geographic search sends the query to that service. Set `widgets.search.pointZoom` (0–22) to frame point results at a specific zoom, even if the viewer is already zoomed in. This does not change automatic fitting of lines or areas, or the zoom button in a feature popup. The standalone example uses the [public Photon demo](https://github.com/komoot/photon#demo-server), which permits moderate traffic and offers no availability guarantee.

### Grid of meridians and parallels

Set `"graticule": true` inside `widgets` to offer a **Grid** button. The grid is off at first; use `{ "initiallyVisible": true }` to start with it on. The spacing follows the zoom and latitude, from 30 degrees to one second of arc, and the lines are labelled. They need no data file, lie under the thematic features and do not react to clicks. On the globe the grid ends at 85° north and south, like the base maps. When URL sharing is enabled, the address records the grid if the reader changed it from the profile's setting.

On maps up to 480 px wide, the Compare, Measure and Grid buttons show only their icons.

### Choosing measurement tools, swipe choices and the layer control

A profile can use the following settings together (the IDs below come from the example map):

```json
{
  "compactBreakpoint": 720,
  "desktopLayerControl": "button",
  "widgets": {
    "measurement": { "tools": ["distance", "area"] },
    "swipe": {
      "enabled": true,
      "initiallyActive": true,
      "initialPosition": 50,
      "allowLayerSelection": true,
      "selectableLayers": { "basemaps": [], "overlays": ["terrain-hillshade"], "featureLayers": [] },
      "right": { "base": "osm-muted", "overlays": [], "featureLayers": ["world-lines"] }
    }
  }
}
```

Measurement tools are listed in display order. The first is selected on opening. Available names are `position`, `distance` and `area`. Use `true` for all three and `false` to disable measurement.

The swipe panel applies the same choices to both tabs. For each category, omit the property to offer every layer, provide IDs to offer a subset, or use an empty array to hide the category. This controls the choices in the swipe panel. Initial visibility is independent: fixed layers can remain visible during comparison. The left side starts from `initialMapState` and `initialFeatureState`; the right uses `widgets.swipe.right`. Without explicit right-side settings, it uses the initial base and no overlays or feature layers.

`compactBreakpoint` is an optional positive integer in CSS pixels (default: `600`). When the map itself
is this wide or narrower, it uses a single Layers button and a compact feature card at the bottom of the map,
with details available on demand. The width of the browser window does not determine the layout of an embedded map.

Above this width, layer groups are shown separately by default (`desktopLayerControl: "groups"`).
Set `desktopLayerControl: "button"` to keep a single Layers button at every width. This does not force the
compact feature card above the breakpoint. The setting does not change the editor or Swipe layout.

Set `"initialFeature": { "layerId": "wrecks", "id": "5" }` to select a feature on startup while keeping
`initialView`. Use the feature layer ID and the stable top-level GeoJSON feature ID as a string, including
for numeric IDs. The feature must match a style rule and be unique in the source. If it is unavailable,
the map opens normally without selecting it. Shared map state in the page URL takes precedence when URL
sharing is enabled; it is not required for this option.
