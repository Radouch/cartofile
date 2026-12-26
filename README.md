# CartoFile

CartoFile turns a few configuration files into an interactive web map. You describe the base maps, your own
GeoJSON data, how it looks in JSON files and what its popups show in HTML templates. CartoFile does the rest. The same map can fill a
whole page or sit inside an article, a museum website or another application.

**[See the example map](https://radouch.github.io/cartofile/)**: capitals, geographic lines and large lakes of the
whole world, made with [Natural Earth](https://www.naturalearthdata.com/) data. There is also an
[embedding example](https://radouch.github.io/cartofile/embedded.html) and an
[editing demo](https://radouch.github.io/cartofile/editing.html) that keeps changes in your browser.

[![CartoFile Swipe comparison of the Great Lakes: OpenStreetMap on the left, NASA Blue Marble imagery on the right, and the same thematic layers on both sides.](docs/images/cartofile-swipe.jpg)](https://radouch.github.io/cartofile/)

*Swipe comparison over the Great Lakes. The same thematic layers stay visible on both sides.*

## Why CartoFile

- **No programming to make a map.** A map uses JSON configuration, optional GeoJSON data and popup templates.
  Changing a colour, popup or starting view means editing a file, not rebuilding the application.
- **Runs on ordinary web hosting.** CartoFile is a set of static files. Upload them to any web space. No database,
  no server process and no account with a map provider are required.
- **Standalone or embedded.** A map is a single `div` element that points to its configuration. A page can hold
  several independent maps, and a map can be embedded from another website.
- **Safe popups.** Popup templates use a small, restricted template language. Feature data is always escaped, and
  configuration can never run JavaScript.
- **Errors you can act on.** Every configuration file is validated when the map starts. An error names the file and
  the exact place that is wrong.
- **Search and measurement.** Search across thematic layers or narrow the results to one layer. Optionally add
  geographic place search with Photon. Measure positions, distances and areas directly on the map: a route shows the
  length of each segment, and the distance follows the mouse.
- **Grid of meridians and parallels.** Readers can turn on a labelled grid whose spacing follows the zoom.
- **Share a map view.** Opt in to keeping the view and open feature in the address bar. Readers can copy the
  browser URL to reopen the same view. See [sharing a view](docs/usage.md#share-the-current-view-from-the-address-bar).
- **Comparison and globe views.** A swipe divider compares different base maps, overlays and thematic layers.
  A 2D/3D switch shows the map as a globe.
- **Multilingual.** The interface is available in English and Czech, and titles, legends and popup texts in the
  configuration can be translated.

## Limits

CartoFile is young. Please check that these limits suit you before you build on it:

- **Raster base maps only.** Base maps and overlays are XYZ, WMS or WMTS image tiles, or terrain shading from
  elevation tiles. Vector tiles are not supported yet. WMS works only in the Web Mercator projection (EPSG:3857).
- **GeoJSON in the browser.** Each GeoJSON file is downloaded whole. This works well for hundreds or a few thousand
  features, not for very large datasets.
- **Simple styling.** Points can be circles or SVG symbols, lines and areas have a colour and width. Labels,
  zoom-dependent styles and clustering are not available yet.
- **Globe view is experimental.** Ordinary web map tiles end at about 85° north and south, so the polar areas of
  the globe are shown in grey.
- **Embedded styles are isolated.** CartoFile uses Shadow DOM and does not load a global Bootstrap stylesheet.
  Use the [documented theme variables or a map-only stylesheet](docs/usage.md#style-an-embedded-map)
  to customize one map without affecting the page or other maps.
- **Feature editing is experimental.** Try editing points, lines and areas in the demo; no change is published.
  See [the editing guide](docs/feature-editing-prototype.md) for limitations and how to integrate your own storage.
- **Tile providers have their own terms.** The example uses public services such as the OpenStreetMap tile servers,
  which allow only light use. For a busy site, choose a provider whose terms fit your traffic.

## Quick start

1. Download `cartofile-<version>.zip` from the [latest release](https://github.com/Radouch/cartofile/releases/latest).
2. Unpack it and upload the `cartofile` folder to your web hosting.
3. Open `https://your-site.example/cartofile/` in a browser. You should see the example world map.
4. Replace the example configuration in the `config` folder with your own data and settings.

The [installation guide](docs/installation.md) explains each step, including building from source. The
[usage guide](docs/usage.md) shows how to make your own map and how to embed it in another page.
If your application creates maps in JavaScript, [import `createMap` from `assets/cartofile-api.js`](docs/usage.md#from-javascript).

## How a map is described

```html
<div
  class="cartofile"
  style="height: 480px"
  data-map-definition="./config/maps/map-definition.json"
  data-map-profile="./config/profiles/single-standalone.json"
  data-map-sync-url
  data-feature-definition="./config/features/feature-definition.json"
  aria-label="Map of our field trips"
></div>
```

- The **map definition** lists the base maps and overlays the reader can choose from.
- The **presentation profile** chooses the starting view, the single or swipe layout and which layers are switched
  on at the start, and enables optional tools such as search, measurement and the grid.
- The optional **feature definition** points to your GeoJSON data and sets symbols, legend entries and popups.
- The optional `data-map-sync-url` attribute lets this map use the page URL for sharing. Leave it off when
  embedding multiple maps.

The complete reference is in [docs/configuration.md](docs/configuration.md). JSON Schemas for all three files are
in [public/schemas](public/schemas), so editors such as VS Code can check your files as you type.

## Planned development

These are directions, not promises or dates:

- Saving edited features back to their source and loading them again.
- Importing and exporting GPX, KML and GeoJSON.
- Better performance with larger datasets, and vector tiles.
- More interface languages.

Ideas and bug reports are welcome in [GitHub Issues](https://github.com/Radouch/cartofile/issues).

## Development

Use [Node.js](https://nodejs.org/) 24 LTS (24.15.0 or later in the 24.x line), as in CI.

```bash
npm ci
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts a local development server with the example pages |
| `npm run test:run` | Runs the automated tests once |
| `npm run typecheck` | Checks the TypeScript code |
| `npm run build` | Validates the configuration, checks types and builds the static site into `dist/` |
| `npm run preview` | Serves the built `dist/` folder locally |

CartoFile is built with [MapLibre GL JS](https://maplibre.org/), [Vue 3](https://vuejs.org/),
[Bootstrap 5](https://getbootstrap.com/), TypeScript and [Vite](https://vite.dev/). See
[CONTRIBUTING.md](CONTRIBUTING.md) before you open a pull request and [docs/testing.md](docs/testing.md) for what
the tests cover.

## License

CartoFile is licensed under the [Mozilla Public License 2.0](LICENSE). You can use it in any website or
application, including commercial and closed-source ones. If you change CartoFile's own files and share the result,
you must share those changes under the same license.

The example data is made with [Natural Earth](https://www.naturalearthdata.com/), which is in the public domain.
Base maps in the example come from their providers under their own terms, as shown in each map's attribution.
