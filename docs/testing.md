# Testing

The runtime currently has automated tests for the configuration schemas (map and feature definitions v2, presentation profiles v3), shared map state, the swipe widget, and the embedding boundary. Browser-facing tests run with Vitest in a simulated browser environment provided by jsdom; checked-in configuration files are validated in a Node environment.

## Swipe Divider And Widget Panel

`tests/SwipeDivider.spec.ts` contains four tests:

1. The divider exposes `role="separator"`, its current position through `aria-valuenow`, and a readable description using the configured side labels.
2. Arrow keys move the divider by 2 percentage points, while Shift plus an arrow key moves it by 10 percentage points.
3. Movement is limited to 0-100%, Home selects 0%, and End selects 100%.
4. A disabled divider reports `aria-disabled="true"` and is removed from the tab order.

`tests/SwipeWidgetPanel.spec.ts` verifies switching between Left and Right tabs, editing basemaps, overlays, and feature layers independently per side, collapsing the panel with Escape, and turning swipe off.

These tests do not currently simulate pointer or touch dragging.

## Configured Styles

`tests/createConfiguredStyle.spec.ts` covers:

1. Configured XYZ, WMS, WMTS, and raster-DEM sources produce raster and hillshade layers in configured order.
2. The strict rendering contract maps to the expected MapLibre paint properties and projection.
3. Attribution is deduplicated across rendered compositions.
4. DEM hillshade does not insert an opaque background layer.
5. GeoJSON sources, feature geometry/property filters, SVG image names, feature
   groups, and feature attribution are compiled above the raster stack.
6. The fixed globe-only polar no-data source and its fill/boundary layers are
   inserted above raster content and below thematic features, without adding
   attribution.

These tests inspect the generated MapLibre style objects. They do not download tiles or compare rendered images.

## Runtime Initialization

`tests/buildEntries.spec.ts` builds the site in memory and checks the stable filenames for both embedding
methods and the named `createMap` export. `tests/initializeMapElements.spec.ts` checks that importing the API
leaves automatic HTML embeds alone.

`tests/createMap.spec.ts` tests the public `createMap` boundary:

1. Passing something other than an `HTMLElement` as the container throws a `TypeError`.
2. Both map-definition and presentation-profile resources are required.
3. Initialization loads both resources, resolves v2 map state, and resolves readiness for a single presentation.
4. A resource failure rejects readiness and renders a contextual error inside the affected map.
5. Unknown layer references report their exact profile path.
6. Disposal destroys the controller once, remains safe when called repeatedly, and clears the host element.
7. A map warning names what failed (tiles, feature symbols, or another map part), remains visible after readiness, and can be dismissed.
8. The 2D/3D control forwards projection changes through the selected controller.
9. Profiles can disable the projection control.
10. A swipe profile creates two synchronized viewports.
11. Disposing during configuration loading rejects the pending readiness promise.

MapLibre is mocked in this suite, so these are lifecycle tests rather than WebGL rendering tests.

## Projection And Viewport Synchronization

`tests/viewportController.spec.ts` verifies projection changes and camera preservation for one map, as well as tolerant feature hit testing and point/line/polygon overlap priority. `tests/swipeController.spec.ts` verifies that the interactive viewport synchronizes camera changes to the secondary viewport and that the secondary viewport remains non-interactive.

`tests/polarNoDataMask.spec.ts` verifies the generated cap and boundary
geometry, opaque styling, projection visibility, and synchronized internal
layer visibility updates. Viewport tests also verify that raster reordering
remains below the mask and that mask layers are excluded from feature hit
testing.

Browser review must additionally verify both poles and the antimeridian over
light, muted, topographic, and imagery basemaps; raster overlays and hillshade;
single and swipe presentations; repeated projection/style changes; and narrow
embedded containers. The review must check the visible boundary, the localized
no-data note, thematic features above the mask, keyboard focus, the accessibility
tree, console errors, and failed network requests.

## Profile Loading

`tests/loadPresentationProfile.spec.ts` contains eight tests:

1. Relative resource URLs resolve against their supplied base URL.
2. Invalid configuration reports the rejected JSON path.
3. Missing properties report their expected path.
4. Zoom and projection-specific latitude limits match MapLibre behavior.
5. HTTP failures and malformed JSON produce contextual errors.
6. Network failures include the resolved profile URL.
7. Request cancellation remains distinguishable from a configuration failure.
8. Cancellation while reading a response body is not misreported as malformed JSON.

## Grid

`tests/graticule.spec.ts` covers the spacing of the grid by zoom and latitude, the lines
around the view, the antimeridian and the poles of the globe, the labels, and the place of
the grid in the style. `tests/mapUrl.spec.ts` covers its state in a shared address.

## Measurement And Selection

`tests/MeasurementPanel.spec.ts` covers live and placed distances, segments, finishing and
restarting a route, and a measurement covered by another panel. `tests/shapeEditing.spec.ts`
covers great circles and the nearest place on a geometry. `tests/featureSelectionStyle.spec.ts`
covers finding a clicked feature in the source data, including text, numeric, missing and
repeated ids.

Browser review must check the labels of the grid and of route segments over light, dark and
imagery basemaps, and measuring by touch on a narrow map.

## Map Definition Loading

`tests/loadMapDefinition.spec.ts` covers resource, redirect, and relative tile-template URL resolution, unique IDs, protocol-specific WMS and WMTS placeholders, base-layer presence, zoom ordering, strict colors and schema errors, network failures, malformed JSON, and cancellation.

`tests/resolveMapState.spec.ts` covers v3 profile state resolution, profile-base fallback, initial and session overlay order, swipe widget state (left mirroring main state, independent right basemap/overlays/feature layers, editing alongside swipe), opacity overrides, duplicate source URLs, and state-store commands.

`tests/loadFeatureDefinition.spec.ts` covers feature-resource and popup-bundle
URL resolution, redirect handling, localized values, template references, and
unsafe symbol-resource rejection. `tests/popupTemplate.spec.ts` covers the
restricted Vue-like syntax, safe bindings, conditions, repetition, and
rejection of executable or unsupported constructs. `tests/featurePopup.spec.ts`
covers localized rendered nodes, relative media URLs, repeated links, and
removal of unsafe links. `tests/featureStyle.spec.ts` covers the declarative
MapLibre feature-style compiler. Feature visibility and independent swipe
membership are also covered by `tests/resolveMapState.spec.ts`.

`tests/localization.spec.ts` covers locale normalization, exact and base-language
content lookup, English fallback, plain-string compatibility, shared runtime
catalog selection, and resolved layer titles.

## HTML Adapter

`tests/initializeMapElements.spec.ts` contains five tests:

1. Every `.cartofile` receives its own map-definition and profile URLs.
2. A missing `data-map-profile` error remains local while valid siblings initialize.
3. A synchronous initialization failure does not stop another map.
4. A page without map elements is a harmless no-op.
5. A missing `data-map-definition` error remains local to its container.

## Checked-In Configuration

`tests/configurationFiles.spec.ts` validates v2 schemas and the checked-in resources:

1. All published v2 JSON Schemas exactly match the schemas used by the runtime.
2. v1-shaped feature resources are rejected rather than silently reinterpreted.
3. Representative v2 definitions, popup bundles, and profiles pass strict Ajv and semantic validation.

## Test Environment

`tests/setup.ts` supplies browser APIs that jsdom does not implement:

- `ResizeObserver`
- `matchMedia`
- Pointer-capture methods

## Commands

- `npm run test:run` runs the automated tests once.
- `npm test` runs Vitest in watch mode.
- `npm run typecheck` verifies strict TypeScript compilation.
- `npm run validate:config` validates the published schemas and checked-in resources.
- `npm run validate:locales` validates every runtime JSON catalog, key set, locale
  value, and interpolation placeholder.
- `npm run build` validates configuration, runs type checking, and creates the production build.

Type checking and building verify source and bundling correctness, but they are not behavioral tests.

## Browser-Verified Behavior

The following behavior is not automated yet and must be checked in a real browser:

- MapLibre camera synchronization and WebGL rendering.
- Raster-DEM decoding and hillshade rendering.
- Real WMS and WMTS image responses, CORS behavior, and service-specific request parameters.
- Network and tile failure handling.
- Pointer and touch dragging.
- Real MapLibre rendering of multiple `.cartofile` elements.
- Keyboard and touch operation of overlay opacity and reorder controls.
- Browser and profile locale selection, exact/base/English fallback, localized
  accessible labels, and MapLibre cooperative-gesture messages.
- Visual alignment and responsive layout.
- Cooperative scrolling in embedded pages.
- GeoJSON symbol loading, feature hit testing, popup focus, Zoom-to-feature, and
  secondary-pane feature interaction.
