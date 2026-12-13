# Feature editing prototype

Feature editing is experimental. Open the [editing demo](https://radouch.github.io/cartofile/editing.html), or serve the release and open `editing.html`. It edits a working copy of the world example data in your browser only.

Use **Edit local GeoJSON** and press **Edit features**. A bar at the top of the map shows that edit mode is on. Points (cities), lines (the geographic lines) and areas (the lakes) can all be edited the same way.

- **Select a feature** by clicking it on the map, or with **Find**, which searches names. A point gets a ring, a line or area gets a glow, and a card offers **Edit details**, **Move** (points) or **Edit geometry** (lines and areas), and **Delete**. The card shows a line's length and an area's size.
- **Add** opens a short list of what the layers can hold, such as Point, Line and Area. With only one kind it is a single button. For a point the cursor turns into a crosshair: click where it belongs, then fill in the form. Esc cancels.
- **Edit details** and **Move** open the same edit panel, on its **Details** or **Location** tab. You can switch tabs at any time without losing changes, a dot marks each tab that has a change, and one **Save** stores both.
- **Details** holds the host's fields and the category as symbol choices. A summary at the bottom shows the location and opens the Location tab.
- **Location** explains how to move the point and has one location field. The field accepts typed or pasted pairs such as `50.0875, 14.4213` or `50.0875° N, 14.4213° E`. Drag the point, click the map or use the arrow keys while the Location tab is open (Shift for bigger steps; not while typing in a field). A dashed ghost and line show where it was, and **Back to the original position** undoes the move. Enter saves. Dragging the point while Details is open switches to Location.
- On narrow maps the Location tab moves the map under a fixed cross instead, and the sheet keeps only what is needed to place the point.
- Esc closes an edit only when nothing has changed yet.
- **Delete** names the feature and marks it in red.

### Lines and areas

- **Edit geometry** opens the same panel on its **Geometry** tab. The line or area gets a square handle on each vertex and a small one between vertices. Drag a vertex to move it. Drag a small handle to add a vertex where you let go, or click it to add one in the middle. Click a vertex to select it: its box shows its coordinates (which can be typed), **◀ ▶** step to the neighbouring vertex, the arrow keys move it (Shift for bigger steps) and Delete or **Delete vertex** removes it. Right-click also deletes a vertex.
- **Back one step** undoes the last drag, insertion, deletion or run of arrow presses. **Back to the original geometry** restores the shape before the edit. A dashed line shows the original shape, and the tab shows the length or area with its change and the number of vertices.
- A line keeps at least 2 vertices and an area at least 3. An area whose edges cross cannot be saved, and the tab says why. Coordinates are rounded to 5 decimals.
- **Add → Line** or **Add → Area** draws a new one: click the map for each vertex while a dashed line follows the mouse. Click the last vertex again, double-click or press Enter to finish a line, and click the first vertex to close an area. **Remove last point** (or Backspace) takes back the last click. Then fill in the form and save.
- On phones the Geometry tab offers bigger handles, and **Move under the cross** moves the selected vertex by moving the map under a fixed cross. Drawing uses the cross as well: move the map and tap **Add point** for each vertex, then **Finish**.
- Multi-part lines and areas and areas with holes keep their geometry. Their details can be edited and the card says why the geometry can't.

After **Save** the feature stays selected and its card comes back, so you can go on with **Edit details** or **Move**. The card says what was saved and, in the local workflow, offers **Undo** for the last change. Cancelling a later edit keeps that Undo. After a delete, a message on the map confirms it instead. If the working copy cannot be saved to browser storage, the bar counts features waiting for export. A feature saved several times counts once. Changes that were published or sent as proposals are not undone by the map. **Open GeoJSON** loads an exported file back into the editor. The example uses the world feature definition, so it displays the categories defined in that configuration.

Switch to **Try a proposal**. Select a feature on the map and choose **Suggest a change** in its details, or choose **Suggest a new feature** in the bottom-left toolbar. Proposal mode has no separate global editing switch. **Submit proposal** puts the request in a demo inbox for the browser session and leaves the displayed data unchanged. A reviewer note goes in request metadata. The example confirms that the proposal was sent and keeps proposals in memory.

The local workflow stores the working copy in this browser profile, not on GitHub or on a server. Reloading the page in the same profile restores it; another browser or profile starts with the example data. **Restore example map** clears only the demo working copy. Use **Download GeoJSON** for a backup, to move the data to another browser, or when storage is disabled or full. Clearing browser data or ending a private browsing session can discard the working copy. Uploading an exported file to a web server is a separate publishing step. On narrow maps the editor uses bottom sheets with Save and Cancel always visible, and keeps the edited point in view above them.

## Integration

An editing profile includes `"editing": { "enabled": true, "featureLayers": ["world-places", "world-lines", "world-lakes"] }`. Use `createMap` with that profile and an `editingIntegration`. The list identifies the feature layers that can start edits. A layer's render filters may affect whether the edited feature stays visible. Each layer can add the geometry kinds it has style rules for. The editor warns about this and gives the host the request to validate.

`src/examples/pointEditingDemo.ts` contains two integrations using the same map editor. They supply the host form and `submit(request, signal)` method. The loading hook can supply a working dataset when opening a file. The form binding updates individual properties, preserving fields the form does not display. New features receive a stable ID from the host when applied. `initialProperties` and the form binding receive `geometryType` (`Point`, `LineString` or `Polygon`), so a host can start a new line in a line category.

`binding.getChoices()` lists the property values from the layer's style rules for the feature's kind of geometry, each with its legend label in the map's language and its symbol (`image` for icon rules, `color` for circles, lines and areas). A form can offer these instead of free text, so a feature never drops out of its layer through a typo. The runtime styles the classes `map-editing__choices` and `map-editing__choice` for radio buttons shown as symbol chips; the example uses them for the category.

In proposal mode, CartoFile provides the entry points, layer and geometry picker, map interactions, and generic confirmation. The host chooses the editable layers, provides project-specific fields through `mountForm`, and decides what `submit` does, for example store a draft or send an email. A receipt can be retained by the integration without appearing in the confirmation. For authenticated editing, an integration with `intent: 'direct'` can opt in to these same entry points with `contextual: true`; the labels then say Edit, Add, and Save. Authorization and persistence remain the host's responsibility.

Undo sends the host an ordinary request with the opposite change and `metadata.undoes` set to the request it reverses. Undoing a deletion is a `create` whose feature keeps its original ID, so the host should keep an ID it receives. Undo is offered only after `applied` with `scope: 'local'`. Call `map.editing?.markChangesSaved()` after the host has exported or stored the local changes, so the edit bar stops counting them.

| Response | What the map displays |
| --- | --- |
| `applied` with `scope: 'local'` | The feature in the working dataset |
| `applied` with `scope: 'published'` | The feature confirmed by a publishing integration |
| `submitted` | A proposal receipt and the previous feature |
| `rejected` | The reason for rejection and the draft for correction |

`map.editing?.subscribe(...)` observes the start, completion and failure of an edit. The host handles submit exactly once per attempt. For a retry of the same request the ID stays the same. Any integration that writes to a server should verify access, validate the content, and recognize repeated requests.

Requests carry GeoJSON `Point`, `LineString` or `Polygon` features (`GeometryFeature`); multi-part features come back with their geometry unchanged. Vertex handles use [Terra Draw](https://github.com/JamesLMilner/terra-draw) (MIT), which loads only when a line or area is edited.

The prototype covers one feature at a time in a single Mercator map. The public editing interface is experimental. Moving a whole line or area, holes and multi-part geometry, snapping, editing on the globe or swipe, and authenticated publishing are future work.
