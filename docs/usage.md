# Usage

This guide shows how to turn the example into your own map and how to put a map into another page. The complete
list of settings is in the [configuration reference](configuration.md).

## The files that make a map

A map on a page is one `div` element with the class `cartofile`:

```html
<div
  class="cartofile"
  data-map-definition="./config/maps/map-definition.json"
  data-map-profile="./config/profiles/single-standalone.json"
  data-map-sync-url
  data-feature-definition="./config/features/feature-definition.json"
  aria-label="Interactive world map"
></div>
```

| File | What it describes | Required |
| --- | --- | --- |
| Map definition (`config/maps/…`) | Base maps and overlays the reader can choose from | Yes |
| Presentation profile (`config/profiles/…`) | Starting view, layers switched on at start, optional widgets (such as swipe), language | Yes |
| Feature definition (`config/features/…`) | Your GeoJSON data, its symbols, legend and popups | No |
| Popup templates (`config/features/popup-templates.html`) | What a popup shows for each kind of feature | With a feature definition |
| GeoJSON data (`config/data/…`) | Your points, lines and areas | With a feature definition |

Paths in `data-…` attributes are relative to the page. Paths inside a configuration file are relative to that
file. Every file starts with a `$schema` line, so editors such as VS Code check it against the JSON Schema while
you type.

## Share the current view from the address bar

Enable `data-map-sync-url` on a standalone map, or pass `syncUrl: true` to `createMap`. Enable it on at most
one map per page; other maps leave the host URL alone. Copy the address from the browser to share the center,
zoom, projection, base map, visible layers and grid. To share an open feature, give it a stable, unique top-level
GeoJSON `id`, which can be a number or text. A feature without such an `id` is left out of the URL, and closing the
popup removes the feature from it.

The URL changes in place, without adding browser history entries; other query parameters are preserved. Layer
opacity, custom stacking and the right Swipe pane are not recorded.

## Search, measurements and grid

Enable `widgets.search` in the presentation profile to search thematic layers. If there are multiple layers,
the panel offers an **All layers** option and a filter for a single layer. The filter only changes search
results, not the map. Set `widgets.search.pointZoom` to choose a zoom level for point results without changing
the separate **Zoom to feature** button. Add a Photon endpoint only if you also want geographic place search.

Enable `widgets.measurement` to let readers inspect coordinates, measure a route or measure an area. See the
[widget configuration](configuration.md#measurement-tools) for available settings.

- **Position:** click the map, or type coordinates and choose **Go to**.
- **Distance:** click along the route. A dashed line follows the mouse with the current length, and each segment shows
  its own. Double-click, or press Enter while the map has focus, to finish. The next click starts a new route.
- **Area:** click around the area. Its size appears after the third point.

**Add map center** adds a point without a mouse. On maps up to 600 px wide, the panel is a low bar and a cross marks
the center of the map. Opening the comparison settings hides the panel but keeps the measurement.

Enable `widgets.graticule` to offer a **Grid** button for meridians and parallels. See the
[grid settings](configuration.md#grid-of-meridians-and-parallels).

## Make your own map

The quickest way is to change the example step by step and reload the page after each step.

### 1. Put in your data

Save your data as a GeoJSON `FeatureCollection` in `config/data/`, for example `config/data/trips.geojson`. Tools
such as [geojson.io](https://geojson.io/) or [QGIS](https://qgis.org/) can create and convert GeoJSON. Coordinates
must be longitude and latitude in WGS 84, which is the GeoJSON standard.

Give every feature a property that says what kind of thing it is, because symbols are chosen by property values:

```json
{
  "type": "Feature",
  "id": "camp-1",
  "geometry": { "type": "Point", "coordinates": [-98.5, 68.9] },
  "properties": {
    "category": "camp",
    "title": { "en": "First camp", "cs": "První tábor" },
    "description": { "en": "We stayed here for two nights." }
  }
}
```

A text can be a plain string or an object with one value per language. English (`en`) is required in such an
object and is used when the reader's language is missing.

### 2. Describe the layers

In `config/features/feature-definition.json`, point the source to your file and describe each layer:

```json
{
  "sources": [
    { "id": "trips", "type": "geojson", "data": "../data/trips.geojson", "attribution": "Our field team" }
  ],
  "layers": [
    {
      "id": "camps",
      "title": { "en": "Camps", "cs": "Tábory" },
      "source": "trips",
      "popupTemplate": "place-details",
      "styles": [
        {
          "id": "camp",
          "geometry": "Point",
          "match": { "property": "category", "values": ["camp"] },
          "style": { "type": "circle", "color": "#b83b27", "radius": 6, "strokeColor": "#ffffff", "strokeWidth": 2 }
        }
      ],
      "legend": [{ "id": "camp-entry", "label": { "en": "Camp", "cs": "Tábor" }, "ruleId": "camp" }]
    }
  ]
}
```

A feature appears on the map only when a style rule matches both its geometry and its property value. If a
feature is missing, check the `match` values first.

### 3. Write the popup

`config/features/popup-templates.html` holds one `<template>` per popup. Values from the feature are written
with double braces and are always shown as plain text:

```html
<template id="place-details">
  <h3 class="feature-title">{{ properties.title | localized }}</h3>
  <p v-if="exists(properties.description)">{{ properties.description | localized }}</p>
</template>
```

The runtime supplies popup typography and spacing; use a [map-only stylesheet](#style-an-embedded-map) for custom template classes. Wrap a related-links heading and its list in a `feature-links-group` container for compact spacing.

The template language allows headings, paragraphs, bold and italic text, images, links, conditions and lists. It
does not allow scripts, event handlers or HTML taken from the data. See the
[configuration reference](configuration.md#feature-definition-v2) for everything it supports.

### 4. Choose base maps and the starting view

`config/maps/map-definition.json` lists the base maps and overlays. Remove those you do not need and add your own
XYZ, WMS or WMTS services. Each layer needs an `attribution` that credits its provider, and you are responsible for
following each provider's terms.

`config/profiles/single-standalone.json` sets the starting view and which layers are on:

```json
{
  "initialView": { "center": [-98.5, 68.9], "zoom": 5, "projection": "mercator" },
  "initialMapState": { "base": "osm-standard", "overlays": [] },
  "initialFeatureState": { "visible": ["camps"] }
}
```

`center` is longitude and latitude. Add `"locale": "cs"` to show the interface in Czech regardless of the reader's
browser.

### 5. Check the result

Reload the page. If something is wrong, the map shows a message that names the file and the exact setting, for
example that `/initialFeatureState/visible/0` in the profile references an unknown feature layer.

## Navigation and layers

The house button closes the current feature and returns to the center and zoom
in the profile, even after opening a shared URL. It preserves the current projection
and layers. To restore the projection, layer visibility, order, opacity, comparison
and grid settings too, open a layer group and choose **Reset map and layers**. This leaves
the map without a selected feature. Reset is unavailable while measuring or editing.

When the browser permits full screen, the button below the house expands only
this map. Press Escape or use the same button to return to the page.

Open **Layers and legend**, then choose **Legend** to see symbols for visible
feature layers. Choose it again to return to the checkboxes. **Reorder** reveals
the buttons for moving layers. The first row draws above the others.

Three starting points for a presentation profile are available without changing
the underlying map data.

| Layout | Profile settings |
| --- | --- |
| Full | Use the default desktop groups and enable search, measurement, grid and comparison as needed. |
| Compact | Set `"desktopLayerControl": "button"` to keep a single Layers button at every width. |
| Minimal | Use the compact setting, set `"allowLayerReorder": false` and `"projectionSwitcher": false`, and omit `widgets`. |

## Swipe comparison

Enable the `swipe` widget in a presentation profile to show a **Compare** button in the bottom-left corner next to the
2D/3D switcher. Readers can turn comparison on or off, drag the vertical divider (or move it with the arrow keys), and
choose different basemaps, overlays, and feature layers for each side. Profiles can also start with swipe active—for
example `config/profiles/swipe-mercator.json` compares terrain shading with the base map, and
`config/profiles/swipe-globe.json` compares OpenStreetMap with NASA Blue Marble on a globe. See
[the configuration reference](configuration.md#presentation-profile-v3).

## Embedding in your own page

Use `cartofile.js` to start maps from HTML attributes. If your application decides when to create a map
or supplies an editing integration, use [`cartofile-api.js` from JavaScript](#from-javascript).

### On the same website

Load the stylesheet and the script once, then add as many `cartofile` elements as you need. Give each map a height,
because a map takes the size of its container:

```html
<link rel="stylesheet" href="/cartofile/assets/cartofile.css" />
<script type="module" src="/cartofile/assets/cartofile.js"></script>

<div
  class="cartofile"
  style="height: 480px"
  data-map-definition="/cartofile/config/maps/map-definition.json"
  data-map-profile="/cartofile/config/profiles/swipe-mercator.json"
  data-feature-definition="/cartofile/config/features/feature-definition.json"
  aria-label="Map of our field trips"
></div>
```

Each map starts independently, and an error in one map does not stop the others. The JavaScript includes the
isolated UI stylesheet. The `cartofile.css` link is optional and kept for compatibility with existing embeds; it
only applies a minimal sizing rule to the map host.

For maps inside long pages, set `"interactionMode": "cooperative"` in the profile. The page then scrolls normally,
and the map zooms with Ctrl (⌘ on a Mac) and the mouse wheel, or moves with two fingers on a touch screen.

### Style an embedded map

CartoFile renders inside Shadow DOM, in the same page and without an iframe. Broad page rules for headings,
buttons and form fields no longer match the map UI, and CartoFile does not load Bootstrap on the host. The host
page still sets the map element's size, and `rem` sizes continue to respect the document's root font size.

Set theme variables on the map element (or on its enclosing page element to theme multiple maps):
```css
#expedition-map {
  --cartofile-text-color: #203047;
  --cartofile-panel-color: #fffaf0;
  --cartofile-accent-color: #256c75;
  --cartofile-link-color: #234f87;
  --cartofile-control-radius: .55rem;
  --cartofile-font-family: system-ui, sans-serif;
}
```

These variables affect the CartoFile interface, not the colors of the basemap tiles or thematic features.
For custom popup template classes or other deliberate CSS overrides, add
`data-map-stylesheet="./franklin-popup.css"` to the particular map element, or pass
`stylesheet: "./franklin-popup.css"` to `createMap`. The external stylesheet is loaded inside that map only.
When upgrading an older embed, move any CSS selectors that target elements *inside* the map into that file.
Built-in theme variables are the stable customization interface; internal control selectors may change.

### On another website

The same lines work when CartoFile is hosted on a different domain from the page, as long as you use full
addresses (`https://maps.example.org/cartofile/...`) and the server that hosts CartoFile allows other websites to
load its files. Browsers check this with CORS headers. On Apache hosting with `mod_headers`, a `.htaccess` file in
the `cartofile` folder can allow it:

```apache
<IfModule mod_headers.c>
  Header set Access-Control-Allow-Origin "*"
</IfModule>
```

GitHub Pages already sends this header.

### From JavaScript

Import `createMap` directly from the installed `assets/cartofile-api.js` module. This example assumes you
uploaded CartoFile to `/cartofile/`. It runs in the browser without a build step or a copy of the source code.

```html
<div id="map" style="height: 480px" aria-label="Map of our field trips"></div>

<script type="module">
  import { createMap } from '/cartofile/assets/cartofile-api.js'

  const map = createMap(document.getElementById('map'), {
    mapDefinition: '/cartofile/config/maps/map-definition.json',
    profile: '/cartofile/config/profiles/single-standalone.json',
    featureDefinition: '/cartofile/config/features/feature-definition.json',
  })

  await map.ready
</script>
```

Importing the API leaves the page untouched until you call `createMap(container, options)`. You can pass
`syncUrl: true`, a custom `stylesheet` or an [`editingIntegration`](feature-editing-prototype.md#integration).
Relative configuration paths resolve against the host page. The map includes its own UI styles.

`map.ready` resolves when the map starts and rejects if startup fails. Call `map.dispose()` before removing
or reusing the container. If the page also loads `cartofile.js` for other maps, reserve the `cartofile`
class for those automatic embeds to avoid initializing a map twice.

Always import from `cartofile-api.js`. The [installation guide](installation.md#install-a-release-on-your-web-hosting)
explains how to upgrade from a generated `createMap-<hash>.js` import.
