<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue'

import { formatCoordinates, matchingRule, parseCoordinates, pointSymbol, featureKey, type Coordinates } from '../editing/featureData'
import { findEditTarget, type EditTarget, type FeatureEditor } from '../editing/featureEditor'
import {
  anchorOf,
  boundsOf,
  distanceInMeters,
  geometryKind,
  isShapeEditable,
  minimumVertices,
  pathLength,
  ringArea,
  shapeGeometry,
  shapeVertices,
} from '../editing/geometry'
import type { GeometryFeature, MountedEditingForm } from '../editing/types'
import { renderFeaturePopup } from '../featurePopup'
import { useLocalization, type UiMessageKey } from '../localization/locale'
import type { EditVisuals, ViewportController } from '../maplibre/viewportController'
import type { FeatureGeometryClassV1, FeatureSelectionV1, ResolvedFeatureLayerV2 } from '../types'

export type EditingMapView = Pick<
  ViewportController,
  'setEditVisuals' | 'setPlacing' | 'setPadding' | 'showPoint' | 'showBounds' | 'getCenter' | 'project' | 'offsetPoint'
>

type Target = EditTarget
type Addition = FeatureEditor['additions'][number]
type Mode = 'closed' | 'browse' | 'place' | 'draw' | 'edit' | 'delete'
type Tab = 'details' | 'location'

const props = defineProps<{
  editor: FeatureEditor
  visibleLayers: readonly ResolvedFeatureLayerV2[]
  selection?: FeatureSelectionV1
  contextual?: boolean
  /** True when the map is narrow enough for bottom sheets. */
  narrow: boolean
  view: EditingMapView
  /** Changes whenever the map moves, so positions on screen can follow it. */
  cameraVersion: number
}>()
const emit = defineEmits<{ visibility: [open: boolean]; clearSelection: []; contextualEnd: [] }>()
const editor = props.editor
const {
  draft, position, longitude, latitude, picking, busy, failure, notice, changeCount, canUndo, detailsChanged,
  shapeKind, vertices, originalVertices, shapeProblem, shapeChanged, geometryReady, canUndoStep,
} = editor
const localization = useLocalization()
const id = useId().replace(/[^A-Za-z0-9_-]/g, '')

const root = ref<HTMLElement>()
const toggleButton = ref<HTMLButtonElement>()
const bar = ref<HTMLElement>()
const findInput = ref<HTMLInputElement>()
const addButton = ref<HTMLButtonElement>()
const cardHeading = ref<HTMLElement>()
const card = ref<HTMLElement>()
const formPanel = ref<HTMLElement>()
const formHeading = ref<HTMLElement>()
const formContainer = ref<HTMLElement>()
const drawSheet = ref<HTMLElement>()
const mountedForm = shallowRef<MountedEditingForm>()
const hostFormFailed = ref(false)

const open = ref(false)
/** True from pressing Save until the draft ends, so only a save, not a cancel, moves the selection. */
let saving = false
const tab = ref<Tab>('details')
const tabs: readonly Tab[] = ['details', 'location']
const findOpen = ref(false)
const addOpen = ref(false)
const query = ref('')
const selectedKey = ref('')
const selectedLayerId = ref('')
/** Where a line or an area was clicked, so its card opens next to that place. */
const selectedAnchor = ref<Coordinates>()
const announcement = ref('')
const locationText = ref('')
const locationValid = ref(true)
/** The vertex of the line or area that the arrow keys, the coordinate field and Delete act on. */
const selectedVertex = ref<number>()
const vertexText = ref('')
const vertexValid = ref(true)
/** On a phone, the selected vertex follows the cross while the map moves. */
const crossVertex = ref(false)
const drawProblem = ref('')
const size = ref({ width: 0, height: 0 })
const sheetHeight = ref(0)
const cardHeight = ref(150)

const additions = editor.additions
const selected = computed(() => editor.targets.value.find(({ key, layer }) =>
  key === selectedKey.value && (!selectedLayerId.value || layer.id === selectedLayerId.value)))
const isShape = computed(() => !!shapeKind.value)
const mode = computed<Mode>(() => {
  if (!open.value) return 'closed'
  const current = draft.value
  if (!current) return 'browse'
  if (current.operation === 'delete') return 'delete'
  if (picking.value) return isShape.value ? 'draw' : 'place'
  return 'edit'
})
/** On a narrow map a position is chosen by moving the map under a fixed cross. */
const crossMode = computed(() => props.narrow && (mode.value === 'draw' ||
  mode.value === 'edit' && tab.value === 'location' && (!isShape.value || crossVertex.value)))
const draftTitle = computed(() => {
  const current = draft.value
  if (!current) return ''
  if (current.before) return titleOf(current.layer, current.before)
  return t('editing.untitled')
})
const locationChanged = computed(() => {
  const before = draft.value?.before
  const now = position.value
  if (!before || !now || before.geometry.type !== 'Point') return false
  const [lng, lat] = before.geometry.coordinates
  return lng !== now[0] || lat !== now[1]
})
const geometryChanged = computed(() => isShape.value ? shapeChanged.value : locationChanged.value)
const movedDistance = computed(() => {
  const before = draft.value?.before
  const now = position.value
  if (!before || before.geometry.type !== 'Point' || !now || !locationChanged.value) return ''
  const [lng, lat] = before.geometry.coordinates
  return formatDistance(distanceInMeters([lng!, lat!], now))
})
/** Length or area of the line or area being edited, with the change against the original. */
const measures = computed(() => {
  const kind = shapeKind.value
  if (!kind) return undefined
  const now = vertices.value
  const old = originalVertices.value
  if (kind === 'LineString') {
    const value = pathLength(now)
    return {
      label: t('editing.length'), value: formatLength(value),
      change: draft.value?.before && shapeChanged.value ? formatChange(value - pathLength(old), formatLength) : '',
    }
  }
  const value = ringArea(now)
  return {
    label: t('editing.area'), value: formatArea(value),
    change: draft.value?.before && shapeChanged.value ? formatChange(value - ringArea(old), formatArea) : '',
  }
})
const vertexTitle = computed(() => selectedVertex.value === undefined ? ''
  : t('editing.vertexTitle', { index: selectedVertex.value + 1, count: vertices.value.length }))

const filteredTargets = computed(() => {
  const words = normalize(query.value).split(/\s+/).filter(Boolean)
  return editor.targets.value
    .map((target) => ({ target, title: titleOf(target.layer, target.feature) }))
    .filter(({ title }) => words.every((word) => normalize(title).includes(word)))
    .sort((left, right) => left.title.localeCompare(right.title, localization.value.requestedLocale))
})

const noticeText = computed(() => {
  const current = notice.value
  if (!current) return ''
  const title = titleOf(current.layer, current.feature)
  if (current.status === 'undone') return t('editing.undone', { title })
  if (current.status === 'submitted') return t('editing.proposalSubmitted', { title })
  if (current.scope === 'published') return t('editing.published', { title })
  return t(current.operation === 'create' ? 'editing.added'
    : current.operation === 'delete' ? 'editing.deleted' : 'editing.changed', { title })
})

/** What the last change did to the feature whose card is open, so the card can say it and offer Undo. */
const cardNotice = computed(() => {
  const current = notice.value
  const target = selected.value
  if (!current || !target || current.layer.id !== target.layer.id || featureKey(current.feature.id) !== target.key) return ''
  if (current.status === 'undone') return t('editing.cardUndone')
  if (current.status === 'submitted') return t('editing.cardSubmitted')
  return t(current.scope === 'published' ? 'editing.cardPublished' : 'editing.cardSaved')
})

const deleteText = computed(() => t(editor.intent === 'proposal' ? 'editing.deleteProposal'
  : editor.intent === 'local' ? 'editing.deleteLocal' : 'editing.deletePublished'))
const saveText = computed(() => t(busy.value ? 'editing.saving'
  : editor.intent === 'proposal' ? 'editing.sendProposal' : 'editing.save'))
const singleAddText = computed(() => additions.length === 1 ? t(addKey(additions[0]!.kind)) : t('editing.add'))

/** Where the card for the selected feature sits next to it on a wide map. */
const cardStyle = computed(() => {
  void props.cameraVersion
  if (props.narrow) return undefined
  const feature = mode.value === 'delete' ? draft.value?.before : selected.value?.feature
  if (!feature) return undefined
  const anchor = feature.geometry.type !== 'Point' && mode.value === 'browse' && selectedAnchor.value
    ? selectedAnchor.value : anchorOf(feature.geometry)
  const point = anchor && props.view.project(anchor)
  if (!point) return undefined
  const width = 344
  const gap = 34
  const { width: mapWidth, height: mapHeight } = size.value
  let left = point.x + gap
  if (left + width > mapWidth - 12) left = point.x - gap - width
  left = Math.max(12, Math.min(left, mapWidth - width - 12))
  const top = Math.max(64, Math.min(point.y - 70, mapHeight - cardHeight.value - 28))
  return { left: left + 'px', top: top + 'px', width: width + 'px' }
})

const crossStyle = computed(() => ({
  left: size.value.width / 2 + 'px',
  top: Math.max(0, size.value.height - sheetHeight.value) / 2 + 'px',
}))

/** The map's center on a phone while drawing, where the next vertex goes. */
const crossCenter = computed(() => {
  void props.cameraVersion
  return mode.value === 'draw' && props.narrow ? props.view.getCenter() : undefined
})

const visuals = computed<EditVisuals | undefined>(() => {
  if (!open.value) return undefined
  const current = draft.value
  if (!current) {
    const target = selected.value
    if (target) return highlight(target.layer, target.feature, 'select')
    const changed = notice.value
    if (changed && changed.status !== 'submitted' && !(changed.status === 'applied' && changed.operation === 'delete') &&
        !(changed.status === 'undone' && changed.operation === 'create')) {
      return highlight(changed.layer, changed.feature, 'select')
    }
    return undefined
  }
  if (current.operation === 'delete' && current.before) return highlight(current.layer, current.before, 'danger')
  const kind = shapeKind.value
  if (kind) {
    const color = editor.symbol.value?.color
    if (mode.value === 'draw') {
      return { drawing: { kind, vertices: vertices.value, ...(color ? { color } : {}), ...(crossCenter.value ? { cursor: crossCenter.value } : {}) } }
    }
    if (!current.shapeEditable) return current.before ? highlight(current.layer, current.before, 'select') : undefined
    return {
      shape: {
        kind, vertices: vertices.value, touch: props.narrow, interactive: !crossVertex.value,
        ...(color ? { color } : {}),
        ...(selectedVertex.value !== undefined ? { selectedVertex: selectedVertex.value } : {}),
      },
      ...(shapeChanged.value && current.before ? { originalShape: current.before.geometry } : {}),
    }
  }
  const now = position.value
  if (!now) return undefined
  const before = current.before?.geometry
  const original = before?.type === 'Point' ? [before.coordinates[0]!, before.coordinates[1]!] as Coordinates : undefined
  const moved = original && (original[0] !== now[0] || original[1] !== now[1])
  return {
    ...(moved ? { original } : {}),
    position: now,
    symbol: editor.symbol.value,
    // Phones move the map under the cross instead, so a scroll of the sheet never drags the point.
    draggable: !props.narrow,
    label: t('editing.markerLabel', { title: draftTitle.value }),
  }
})

function highlight(layer: ResolvedFeatureLayerV2, feature: GeometryFeature, tone: 'select' | 'danger'): EditVisuals | undefined {
  if (feature.geometry.type === 'Point') {
    const [lng, lat] = feature.geometry.coordinates
    return { selected: { coordinates: [lng!, lat!], tone, symbol: pointSymbol(layer, feature.properties) } }
  }
  return { selectedShape: { geometry: feature.geometry, tone } }
}

function t(key: UiMessageKey, parameters?: Readonly<Record<string, string | number>>) {
  return localization.value.translate(key, parameters)
}

function addKey(kind: FeatureGeometryClassV1): UiMessageKey {
  return kind === 'LineString' ? 'editing.addLine' : kind === 'Polygon' ? 'editing.addArea' : 'editing.addPoint'
}

function kindKey(kind: FeatureGeometryClassV1): UiMessageKey {
  return kind === 'LineString' ? 'editing.kindLine' : kind === 'Polygon' ? 'editing.kindArea' : 'editing.kindPoint'
}

function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase()
}

function titleOf(layer: ResolvedFeatureLayerV2, feature: GeometryFeature): string {
  const anchor = anchorOf(feature.geometry) ?? [0, 0]
  const { title } = renderFeaturePopup(layer, {
    layerId: layer.id, featureId: String(feature.id ?? ''), properties: feature.properties ?? {},
    geometry: feature.geometry, anchor,
  }, localization.value.requestedLocale)
  return title.trim() || t('editing.untitled')
}

function kindOf(feature: GeometryFeature): FeatureGeometryClassV1 {
  return geometryKind(feature.geometry) ?? 'Point'
}

function symbolOf(target: Pick<Target, 'layer' | 'feature'>) {
  return pointSymbol(target.layer, target.feature.properties, kindOf(target.feature))
}

function choiceLabel(target: Pick<Target, 'layer' | 'feature'>): string {
  const rule = matchingRule(target.layer, target.feature.properties, kindOf(target.feature))
  return target.layer.legend.find(({ ruleId }) => ruleId === rule?.id)?.label ?? target.layer.title
}

/** The second line of a card: where a point is, how long a line is, or how big an area is. */
function measureOf(feature: GeometryFeature): string {
  const geometry = feature.geometry
  if (geometry.type === 'Point') return formatCoordinates(geometry.coordinates[0]!, geometry.coordinates[1]!)
  if (geometry.type === 'LineString') return formatLength(pathLength(shapeVertices(geometry)))
  if (geometry.type === 'Polygon') return formatArea(ringArea(shapeVertices(geometry)))
  return ''
}

function numberFormat(options: Intl.NumberFormatOptions) {
  return new Intl.NumberFormat(localization.value.requestedLocale, options)
}

function formatLength(meters: number): string {
  const kilometers = Math.abs(meters) >= 1000
  return numberFormat({ style: 'unit', unit: kilometers ? 'kilometer' : 'meter', maximumFractionDigits: kilometers ? 1 : 0 })
    .format(kilometers ? meters / 1000 : meters)
}

function formatArea(squareMeters: number): string {
  const size = Math.abs(squareMeters)
  if (size >= 1e6) return numberFormat({ maximumFractionDigits: 2 }).format(squareMeters / 1e6) + ' km²'
  if (size >= 1e4) return numberFormat({ style: 'unit', unit: 'hectare', maximumFractionDigits: 1 }).format(squareMeters / 1e4)
  return numberFormat({ maximumFractionDigits: 0 }).format(squareMeters) + ' m²'
}

function formatChange(change: number, format: (value: number) => string): string {
  const text = format(Math.abs(change))
  return (change < 0 ? '−' : '+') + text
}

function formatDistance(meters: number): string {
  return t('editing.movedBy', { distance: formatLength(meters) })
}

function focusLater(element: () => HTMLElement | undefined) {
  void nextTick(() => element()?.focus())
}

function showFeature(feature: GeometryFeature, center = false) {
  const geometry = feature.geometry
  if (geometry.type === 'Point') {
    props.view.showPoint([geometry.coordinates[0]!, geometry.coordinates[1]!], center)
    return
  }
  const bounds = boundsOf(geometry)
  if (bounds) props.view.showBounds(bounds)
}

function setOpen(value: boolean) {
  if (!value && draft.value) return
  open.value = value
  findOpen.value = false
  addOpen.value = false
  selectedKey.value = ''
  if (value) selectFromMap(props.selection)
  else {
    editor.dismissNotice()
    emit('clearSelection')
  }
  emit('visibility', value)
  focusLater(() => value ? bar.value : toggleButton.value)
}

function selectFromMap(selection: FeatureSelectionV1 | undefined) {
  if (draft.value) return
  if (!selection) {
    selectedKey.value = ''
    return
  }
  const match = findEditTarget(editor.targets.value, selection)
  selectedKey.value = match?.key ?? ''
  selectedLayerId.value = match?.layer.id ?? ''
  selectedAnchor.value = match ? [selection.anchor[0], selection.anchor[1]] : undefined
  if (match) {
    findOpen.value = false
    addOpen.value = false
    announcement.value = t('editing.selected', { title: titleOf(match.layer, match.feature) })
  }
}

function chooseFromList(target: Target) {
  selectedKey.value = target.key
  selectedLayerId.value = target.layer.id
  selectedAnchor.value = undefined
  findOpen.value = false
  query.value = ''
  showFeature(target.feature, true)
  announcement.value = t('editing.selected', { title: titleOf(target.layer, target.feature) })
  focusLater(() => cardHeading.value)
}

function toggleFind() {
  findOpen.value = !findOpen.value
  addOpen.value = false
  if (findOpen.value) focusLater(() => findInput.value)
}

function onAddClick() {
  if (additions.length === 1) {
    startAdd(additions[0]!)
    return
  }
  addOpen.value = !addOpen.value
  findOpen.value = false
  if (addOpen.value) focusLater(() => root.value?.querySelector<HTMLElement>('.map-editing__add-item') ?? undefined)
}

function startAdd(addition: Addition) {
  selectedKey.value = ''
  findOpen.value = false
  addOpen.value = false
  tab.value = 'details'
  drawProblem.value = ''
  selectedVertex.value = undefined
  editor.begin('create', addition.layer.id, undefined, addition.kind)
  if (draft.value) picking.value = true
}

function startEdit(operation: 'update' | 'delete', start: Tab = 'details') {
  const target = selected.value
  if (!target) return
  tab.value = start
  findOpen.value = false
  addOpen.value = false
  selectedVertex.value = undefined
  crossVertex.value = false
  editor.begin(operation, target.layer.id, target.key)
  if (!draft.value) return
  if (operation === 'delete') focusLater(() => cardHeading.value)
  else focusLater(() => start === 'location' ? locationPane() : formHeading.value)
}

function tabButton(name: Tab): HTMLElement | undefined {
  return formPanel.value?.querySelector<HTMLElement>(`#${id}-tab-${name}`) ?? undefined
}

function tabChanged(name: Tab): boolean {
  return name === 'details' ? detailsChanged.value : geometryChanged.value
}

/** The Location tab's content. Focus goes here, not to the tab, so the arrow keys move the point. */
function locationPane(): HTMLElement | undefined {
  return formPanel.value?.querySelector<HTMLElement>(`#${id}-pane-location`) ?? undefined
}

function onTabClick(name: Tab, event: MouseEvent) {
  selectTab(name)
  // A click (detail > 0) means the mouse. Keyboard users stay on the tabs and switch them with the arrow keys.
  if (name === 'location' && event.detail > 0) focusLater(locationPane)
}

function selectTab(name: Tab, focus = false) {
  tab.value = name
  if (focus) focusLater(() => tabButton(name))
}

function onTabKeydown(event: KeyboardEvent) {
  const index = tabs.indexOf(tab.value)
  const next = event.key === 'ArrowRight' ? tabs[(index + 1) % tabs.length]
    : event.key === 'ArrowLeft' ? tabs[(index + tabs.length - 1) % tabs.length]
      : event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[tabs.length - 1] : undefined
  if (!next) return
  event.preventDefault()
  selectTab(next, true)
}

function resetLocation() {
  const before = draft.value?.before?.geometry
  if (before?.type !== 'Point') return
  const original: Coordinates = [before.coordinates[0]!, before.coordinates[1]!]
  editor.setPosition(original)
  if (crossMode.value) props.view.showPoint(original, true, true)
}

function resetShape() {
  stopCrossVertex()
  editor.resetShape()
  if (selectedVertex.value !== undefined && selectedVertex.value >= vertices.value.length) selectedVertex.value = undefined
}

function undoStep() {
  stopCrossVertex()
  editor.undoStep()
  if (selectedVertex.value !== undefined && selectedVertex.value >= vertices.value.length) selectedVertex.value = undefined
}

function cancelPlacing() {
  saving = false
  if (draft.value?.operation === 'create' && (isShape.value || !position.value)) {
    editor.cancel()
    focusLater(() => bar.value)
    return
  }
  picking.value = false
}

function cancelDraft() {
  const key = draft.value?.key
  saving = false
  stopCrossVertex(false)
  editor.cancel()
  if (!draft.value) {
    selectedKey.value = key ?? ''
    focusLater(() => key ? cardHeading.value : bar.value)
  }
}

function confirm() {
  try {
    if (mountedForm.value?.validate?.() === false) return
    if (draft.value?.operation !== 'delete' && !isShape.value && !locationValid.value) return
    if (draft.value?.operation !== 'delete' && !geometryReady.value) return
    stopCrossVertex()
    saving = true
    void editor.submit()
  } catch (error) {
    editor.reportFailure(error instanceof Error ? error.message : String(error))
  }
}

function onLocationInput(event: Event) {
  locationText.value = (event.target as HTMLInputElement).value
  const parsed = parseCoordinates(locationText.value)
  locationValid.value = !!parsed
  if (parsed) {
    longitude.value = String(parsed[0])
    latitude.value = String(parsed[1])
    // Under the cross the map follows the typed point, so the cross keeps marking the real position.
    if (crossMode.value) props.view.showPoint(parsed, true, true)
  }
}

function onVertexInput(event: Event) {
  vertexText.value = (event.target as HTMLInputElement).value
  const parsed = parseCoordinates(vertexText.value)
  vertexValid.value = !!parsed
  const index = selectedVertex.value
  if (parsed && index !== undefined) {
    editor.moveVertex(index, parsed)
    props.view.showPoint(parsed, crossVertex.value, crossVertex.value)
  }
}

/** Selects a vertex of the line or area, or none. On a phone the map brings it into view. */
function selectVertex(index: number | undefined, reveal = false) {
  stopCrossVertex()
  selectedVertex.value = index
  const vertex = index === undefined ? undefined : vertices.value[index]
  if (!vertex) return
  announcement.value = t('editing.vertexTitle', { index: index! + 1, count: vertices.value.length })
  if (reveal) props.view.showPoint(vertex, props.narrow)
}

function stepVertex(step: 1 | -1) {
  const count = vertices.value.length
  if (!count) return
  const current = selectedVertex.value
  const next = current === undefined ? (step > 0 ? 0 : count - 1) : (current + step + count) % count
  selectVertex(next, true)
}

function deleteSelectedVertex() {
  const index = selectedVertex.value
  if (index === undefined || !editor.deleteVertex(index)) return
  selectedVertex.value = vertices.value.length ? Math.min(index, vertices.value.length - 1) : undefined
}

function startCrossVertex() {
  const index = selectedVertex.value
  const vertex = index === undefined ? undefined : vertices.value[index]
  if (!vertex) return
  crossVertex.value = true
  void nextTick(() => {
    syncInsets()
    props.view.showPoint(vertex, true, true)
  })
}

/** Ends moving a vertex under the cross. The move then becomes one step that Back one step undoes. */
function stopCrossVertex(keep = true) {
  if (!crossVertex.value) return
  crossVertex.value = false
  if (keep) editor.setVertices(vertices.value, true)
}

function screenDistance(from: Coordinates, to: Coordinates): number {
  const a = props.view.project(from)
  const b = props.view.project(to)
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : Infinity
}

function nearestVertex(coordinates: Coordinates, tolerance: number): number | undefined {
  let best: number | undefined
  let bestDistance = tolerance
  vertices.value.forEach((vertex, index) => {
    const distance = screenDistance(coordinates, vertex)
    if (distance <= bestDistance) {
      best = index
      bestDistance = distance
    }
  })
  return best
}

/** Adds a vertex where the map was clicked, or finishes on a click on the last vertex, or on the first of an area. */
function drawAt(coordinates: Coordinates) {
  const kind = shapeKind.value
  if (!kind) return
  drawProblem.value = ''
  const placed = vertices.value
  const last = placed[placed.length - 1]
  if (last && screenDistance(coordinates, last) <= 10) {
    if (placed.length >= minimumVertices(kind)) finishDrawing()
    return
  }
  if (kind === 'Polygon' && placed.length >= 3 && screenDistance(coordinates, placed[0]!) <= 10) {
    finishDrawing()
    return
  }
  editor.addVertex(coordinates)
}

function addVertexAtCross() {
  const center = props.view.getCenter()
  if (center) drawAt(center)
}

function removeLastVertex() {
  drawProblem.value = ''
  editor.removeLastVertex()
}

function finishDrawing() {
  const problem = editor.finishDrawing()
  drawProblem.value = problem ? shapeProblemText(problem) : ''
  if (problem) return
  focusLater(() => formHeading.value)
  // The panel opens over the map, so move the new shape clear of it.
  void nextTick(() => {
    syncInsets()
    const kind = shapeKind.value
    const bounds = kind && boundsOf(shapeGeometry(kind, vertices.value))
    if (bounds) props.view.showBounds(bounds)
  })
}

function shapeProblemText(problem: NonNullable<typeof shapeProblem.value>): string {
  if (problem === 'crossesItself') return t('editing.crossesItself')
  return t(shapeKind.value === 'Polygon' ? 'editing.tooFewArea' : 'editing.tooFewLine')
}

/** Handles a click on the map while a feature is being edited. Returns true when the click was used. */
function handleMapPoint(coordinates: Coordinates): boolean {
  if (!draft.value) return false
  if (mode.value === 'place') return editor.choosePosition(coordinates)
  if (mode.value === 'draw') {
    if (!props.narrow) drawAt(coordinates)
    return true
  }
  if (mode.value !== 'edit') return true
  if (isShape.value) {
    if (!draft.value.shapeEditable) return true
    const index = nearestVertex(coordinates, props.narrow ? 24 : 12)
    if (index !== undefined) {
      if (tab.value !== 'location') tab.value = 'location'
      selectVertex(index)
    } else if (selectedVertex.value !== undefined) {
      selectVertex(undefined)
    }
    return true
  }
  if (tab.value === 'location' && !props.narrow) editor.setPosition(coordinates)
  return true
}

/** Takes a change made with the handles on the map, and selects the vertex that was moved or added. */
function handleShapeChange(next: Coordinates[], final: boolean) {
  if (mode.value !== 'edit' || !isShape.value) return
  const before = vertices.value
  const same = next.length === before.length && next.every((vertex, index) =>
    Math.abs(vertex[0] - before[index]![0]) <= 1e-9 && Math.abs(vertex[1] - before[index]![1]) <= 1e-9)
  if (same && !final) return
  if (!editor.setVertices(next, final) || same) return
  if (next.length === before.length + 1 || next.length === before.length) {
    const changed = next.findIndex((vertex, index) => !before[index] ||
      Math.abs(vertex[0] - before[index]![0]) > 1e-9 || Math.abs(vertex[1] - before[index]![1]) > 1e-9)
    if (changed >= 0) selectedVertex.value = changed
  } else {
    selectedVertex.value = undefined
  }
  if (tab.value !== 'location') tab.value = 'location'
}

const ARROW_STEPS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
}

/**
 * Moves the point, or the selected vertex, with the arrow keys while the location is being edited.
 * It listens before the map does, so the map does not pan at the same time, and leaves keys alone in fields and on the tabs.
 */
function onArrowKey(event: KeyboardEvent) {
  const step = ARROW_STEPS[event.key]
  if (!step || mode.value !== 'edit' || tab.value !== 'location' || props.narrow || busy.value) return
  if (event.altKey || event.ctrlKey || event.metaKey) return
  const target = event.target instanceof HTMLElement ? event.target : undefined
  if (target?.closest('input, textarea, select, [contenteditable]')) return
  // On the tabs, left and right switch tabs, while up and down still move the point.
  if (target?.closest('[role="tab"]') && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) return
  if (target && formContainer.value?.contains(target)) return
  const index = selectedVertex.value
  const now = isShape.value ? index === undefined ? undefined : vertices.value[index] : position.value
  if (!now) return
  const pixels = event.shiftKey ? 10 : 1
  const next = props.view.offsetPoint(now, step[0] * pixels, step[1] * pixels)
  event.preventDefault()
  event.stopPropagation()
  if (!next) return
  if (!isShape.value) {
    editor.setPosition(next)
    return
  }
  // Presses close together count as one step, so Back one step undoes the whole nudge.
  editor.moveVertex(index!, next, false)
  clearTimeout(arrowStepTimer)
  arrowStepTimer = setTimeout(() => editor.setVertices(vertices.value, true), 700)
}
let arrowStepTimer: ReturnType<typeof setTimeout> | undefined

function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || !open.value) return
  const inField = event.target instanceof HTMLElement && !!event.target.closest('input, textarea, select, button, a')
  const typing = event.target instanceof HTMLElement && !!event.target.closest('input, textarea, select, [contenteditable]')
  if (event.key === 'Escape') {
    if (mode.value === 'place' || mode.value === 'draw') cancelPlacing()
    else if (mode.value === 'delete') cancelDraft()
    else if (mode.value === 'edit' && crossVertex.value) stopCrossVertex()
    else if (mode.value === 'edit' && selectedVertex.value !== undefined && !typing) selectVertex(undefined)
    // Esc only closes an edit that has nothing to lose.
    else if (mode.value === 'edit' && draft.value?.operation === 'update' && !geometryChanged.value &&
      !detailsChanged.value) cancelDraft()
    else if (mode.value === 'browse' && addOpen.value) {
      addOpen.value = false
      focusLater(() => addButton.value)
    } else if (mode.value === 'browse' && findOpen.value) {
      findOpen.value = false
      focusLater(() => bar.value)
    } else if (mode.value === 'browse' && selectedKey.value) {
      selectedKey.value = ''
      emit('clearSelection')
    } else return
    event.preventDefault()
  } else if (mode.value === 'draw' && !typing && (event.key === 'Enter' || event.key === 'Backspace')) {
    event.preventDefault()
    if (event.key === 'Enter') finishDrawing()
    else removeLastVertex()
  } else if ((event.key === 'Delete' || event.key === 'Backspace') && mode.value === 'edit' && tab.value === 'location' &&
    isShape.value && selectedVertex.value !== undefined && !typing) {
    event.preventDefault()
    deleteSelectedVertex()
  } else if (event.key === 'Enter' && mode.value === 'edit' && tab.value === 'location' && !inField &&
    !busy.value && geometryReady.value && (isShape.value || locationValid.value)) {
    event.preventDefault()
    confirm()
  }
}

function beginContextualUpdate(selection: FeatureSelectionV1, operation: 'update' | 'delete' = 'update') {
  if (!props.contextual || open.value || busy.value || (operation === 'delete' && editor.intent !== 'local')) return
  selectFromMap(selection)
  startEdit(operation)
  return revealContextualDraft()
}

function beginContextualCreate(addition: Addition) {
  if (!props.contextual || open.value || busy.value) return
  startAdd(addition)
  return revealContextualDraft()
}

function revealContextualDraft() {
  if (!draft.value) return
  open.value = true
  emit('visibility', true)
  if (picking.value) focusLater(() => bar.value)
  return true
}

defineExpose({ handleMapPoint, handleShapeChange, beginContextualUpdate, beginContextualCreate })

watch(() => props.selection, (selection) => {
  if (open.value) selectFromMap(selection)
})
watch(selected, (target) => {
  if (!target && mode.value === 'browse') selectedKey.value = ''
})
watch(draft, (current, previous) => {
  if (current || !previous) return
  tab.value = 'details'
  selectedVertex.value = undefined
  crossVertex.value = false
  drawProblem.value = ''
  const changed = notice.value
  const saved = saving
  saving = false
  if (props.contextual) {
    if (saved && changed?.status === 'applied' && changed.operation === 'delete') emit('clearSelection')
    selectedKey.value = ''
    open.value = false
    emit('visibility', false)
    emit('contextualEnd')
    return
  }
  if (!saved || !changed) return
  // Stay on the feature after saving, so the next change is one click away.
  const key = changed.status === 'applied' && changed.operation === 'delete' ? undefined : featureKey(changed.feature.id)
  const target = key ? editor.targets.value.find((item) => item.layer.id === changed.layer.id && item.key === key) : undefined
  selectedKey.value = target?.key ?? ''
  selectedLayerId.value = target?.layer.id ?? ''
  selectedAnchor.value = undefined
  if (!target) emit('clearSelection')
  focusLater(() => target ? cardHeading.value : bar.value)
  // On a phone the card becomes a sheet, so bring the feature back above it.
  if (target && props.narrow) {
    void nextTick(() => {
      syncInsets()
      showFeature(target.feature)
    })
  }
})
watch([latitude, longitude], ([lat, lng]) => {
  const parsed = parseCoordinates(locationText.value)
  if (parsed && String(parsed[0]) === lng && String(parsed[1]) === lat) return
  locationText.value = lng.trim() && lat.trim() ? formatCoordinates(lng, lat) : ''
  locationValid.value = true
}, { immediate: true })
watch([vertices, selectedVertex], ([list, index]) => {
  const vertex = index === undefined ? undefined : list[index]
  const parsed = parseCoordinates(vertexText.value)
  if (vertex && parsed && parsed[0] === vertex[0] && parsed[1] === vertex[1]) return
  vertexText.value = vertex ? formatCoordinates(vertex[0], vertex[1]) : ''
  vertexValid.value = true
})
watch(visuals, (value) => props.view.setEditVisuals(value), { immediate: true })
watch(() => mode.value === 'place' || mode.value === 'draw', (placing) => props.view.setPlacing(placing), { immediate: true })

/** Measures the open sheet or panel and tells the map which part of it is covered. */
function syncInsets() {
  if (root.value) size.value = { width: root.value.clientWidth, height: root.value.clientHeight }
  if (card.value) cardHeight.value = card.value.offsetHeight
  const form = formPanel.value?.offsetParent ? formPanel.value : undefined
  // The edit bar floats over the top of the map, so a point under it does not count as visible.
  const top = bar.value?.offsetParent ? bar.value.offsetTop + bar.value.offsetHeight : 0
  if (props.narrow) {
    sheetHeight.value = (form ?? drawSheet.value ?? card.value)?.offsetHeight ?? 0
    props.view.setPadding({ top, bottom: sheetHeight.value })
  } else {
    sheetHeight.value = 0
    props.view.setPadding({ top, right: form ? form.offsetWidth + 24 : 0 })
  }
}

// Keep the feature clear of panels and sheets, and bring it into view when an edit starts.
watch([mode, tab, () => props.narrow, selected, crossVertex], syncInsets, { flush: 'post' })
watch([mode, tab], ([current, currentTab], [previous, previousTab]) => {
  if (current === previous && (currentTab === previousTab || !props.narrow)) return
  if (currentTab !== previousTab) stopCrossVertex()
  // The sheet changes height with the tab, so measure it before placing the feature.
  syncInsets()
  const before = draft.value?.before
  if (isShape.value) {
    if (before && current !== previous && (current === 'edit' || current === 'delete')) showFeature(before)
    return
  }
  const feature = current === 'delete' ? before : before ?? selected.value?.feature
  const old = feature?.geometry.type === 'Point' ? [feature.geometry.coordinates[0]!, feature.geometry.coordinates[1]!] as Coordinates : undefined
  const now = position.value ?? old
  if (!now) {
    if (feature && current === 'delete') showFeature(feature)
    return
  }
  if (crossMode.value) props.view.showPoint(now, true, true)
  else if (current === 'edit' || current === 'delete') props.view.showPoint(now)
}, { flush: 'post' })
// Dragging the point while the details are open shows the location it now has.
watch(position, (now, before) => {
  if (now && before && mode.value === 'edit' && tab.value === 'details' && !props.narrow) tab.value = 'location'
})
// Under the cross, the point or the selected vertex follows the map center.
watch(() => props.cameraVersion, () => {
  if (!crossMode.value || mode.value !== 'edit') return
  const center = props.view.getCenter()
  if (!center) return
  if (!isShape.value) editor.setPosition(center)
  else if (crossVertex.value && selectedVertex.value !== undefined) editor.moveVertex(selectedVertex.value, center, false)
})

watch([formContainer, draft], ([element, active], _, onCleanup) => {
  hostFormFailed.value = false
  if (!element || !active?.binding || !editor.mountForm) return
  try {
    const form = editor.mountForm(element, active.binding)
    mountedForm.value = form
    onCleanup(() => {
      try {
        form.dispose()
      } finally {
        mountedForm.value = undefined
        element.replaceChildren()
      }
    })
  } catch (error) {
    hostFormFailed.value = true
    editor.reportFailure(error instanceof Error ? error.message : String(error))
  }
}, { flush: 'post' })

let resizeObserver: ResizeObserver | undefined
onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('keydown', onArrowKey, true)
  resizeObserver = new ResizeObserver(syncInsets)
  if (root.value) resizeObserver.observe(root.value)
})
watch([card, formPanel, drawSheet], (elements) => {
  if (!resizeObserver) return
  for (const element of elements) if (element) resizeObserver.observe(element)
}, { flush: 'post' })
onBeforeUnmount(() => {
  clearTimeout(arrowStepTimer)
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('keydown', onArrowKey, true)
  resizeObserver?.disconnect()
  props.view.setEditVisuals(undefined)
  props.view.setPlacing(false)
  props.view.setPadding({})
})
</script>

<template>
  <div ref="root" class="map-editing" :class="{ 'map-editing--narrow': narrow }" @click.stop>
    <button
      v-if="!open && !contextual"
      ref="toggleButton"
      type="button"
      class="map-edit-button map-editing__toggle"
      @click="setOpen(true)"
    >
      <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" /></svg>
      {{ t('editing.open') }}
    </button>

    <template v-if="open">
      <div
        v-if="mode === 'browse' || mode === 'place' || mode === 'draw'"
        ref="bar"
        class="map-editing__bar"
        role="toolbar"
        tabindex="-1"
        :aria-label="t('editing.modeTitle')"
        :aria-busy="busy"
      >
        <template v-if="mode === 'browse'">
          <p class="map-editing__bar-text">
            <strong>{{ t('editing.modeTitle') }}</strong>
            <span
              v-if="editor.intent === 'local' && changeCount > 0"
              class="map-editing__pill"
              :title="t('editing.unsavedTitle')"
            >
              {{ t('editing.unsaved', { count: changeCount }) }}
            </span>
            <span v-if="!narrow" class="map-editing__bar-hint">· {{ t('editing.browseHint') }}</span>
          </p>
          <button
            type="button"
            class="map-edit-button map-edit-button--bar"
            :class="{ 'map-edit-button--icon': narrow }"
            :aria-expanded="findOpen"
            :aria-controls="id + '-find'"
            :aria-label="narrow ? t('editing.find') : undefined"
            @click="toggleFind"
          >
            <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="m20 20-4.5-4.5" /></svg>
            <span v-if="!narrow">{{ t('editing.find') }}</span>
          </button>
          <div class="map-editing__add">
            <button
              ref="addButton"
              type="button"
              class="map-edit-button map-edit-button--bar map-edit-button--primary"
              :class="{ 'map-edit-button--icon': narrow }"
              :aria-label="narrow ? singleAddText : undefined"
              :aria-expanded="additions.length > 1 ? addOpen : undefined"
              :aria-controls="additions.length > 1 ? id + '-add' : undefined"
              :disabled="busy"
              @click="onAddClick"
            >
              <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              <span v-if="!narrow">{{ singleAddText }}</span>
              <svg v-if="additions.length > 1 && !narrow" class="map-edit-icon map-edit-icon--small" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </button>
            <ul v-if="addOpen" :id="id + '-add'" class="map-editing__add-menu" :aria-label="t('editing.addMenuLabel')">
              <li v-for="addition in additions" :key="addition.layer.id + addition.kind">
                <button type="button" class="map-editing__add-item" @click="startAdd(addition)">
                  <span class="map-edit-kind" :class="'map-edit-kind--' + addition.kind" aria-hidden="true"></span>
                  <span class="map-editing__add-text">
                    <strong>{{ t(kindKey(addition.kind)) }}</strong>
                    <span class="map-editing__muted">{{ addition.layer.title }}</span>
                  </span>
                </button>
              </li>
            </ul>
          </div>
          <button type="button" class="map-edit-button map-edit-button--bar" :disabled="busy" @click="setOpen(false)">
            {{ t('editing.done') }}
          </button>
        </template>

        <template v-else-if="mode === 'place'">
          <p class="map-editing__bar-text" role="status">
            <strong>{{ t('editing.addPoint') }}</strong>
            <span v-if="contextual && draft"> · {{ draft.layer.title }}</span>
            <span class="map-editing__bar-hint">
              · {{ t('editing.placeHint') }}
              <template v-if="!narrow">· {{ t('editing.escCancels') }}</template>
            </span>
          </p>
          <button type="button" class="map-edit-button map-edit-button--bar" @click="cancelPlacing">
            {{ t('editing.cancel') }}
          </button>
        </template>

        <template v-else>
          <p class="map-editing__bar-text" role="status">
            <strong>{{ t(shapeKind === 'Polygon' ? 'editing.newArea' : 'editing.newLine') }}</strong>
            <span v-if="contextual && draft"> · {{ draft.layer.title }}</span>
            <span v-if="!narrow" class="map-editing__bar-hint">
              · {{ t(shapeKind === 'Polygon' ? 'editing.drawAreaHint' : 'editing.drawLineHint') }}
            </span>
            <span v-if="measures && vertices.length > 1" class="map-editing__pill map-editing__pill--plain map-editing__numbers">{{ measures.value }}</span>
          </p>
          <template v-if="!narrow">
            <button
              type="button"
              class="map-edit-button map-edit-button--bar"
              :disabled="!vertices.length"
              @click="removeLastVertex"
            >
              <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10h11a5 5 0 0 1 0 10H9M4 10l4-4M4 10l4 4" /></svg>
              {{ t('editing.undoVertex') }}
            </button>
            <button
              type="button"
              class="map-edit-button map-edit-button--bar map-edit-button--primary"
              :disabled="!shapeKind || vertices.length < minimumVertices(shapeKind)"
              @click="finishDrawing"
            >{{ t('editing.finish') }}</button>
          </template>
          <button type="button" class="map-edit-button map-edit-button--bar" @click="cancelPlacing">
            {{ t('editing.cancel') }}
          </button>
        </template>
      </div>
      <p v-if="mode === 'draw' && drawProblem && !narrow" class="map-editing__toast map-editing__toast--error" role="alert">
        {{ drawProblem }}
      </p>

      <section
        v-if="mode === 'draw' && narrow"
        ref="drawSheet"
        class="map-editing__card map-editing__sheet map-editing__draw-sheet"
        :aria-label="t(shapeKind === 'Polygon' ? 'editing.newArea' : 'editing.newLine')"
      >
        <p class="map-editing__help">{{ t('editing.drawHintCross') }}</p>
        <p v-if="drawProblem" class="map-editing__error" role="alert">{{ drawProblem }}</p>
        <div class="map-editing__actions">
          <button type="button" class="map-edit-button map-edit-button--primary" @click="addVertexAtCross">
            <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            {{ t('editing.addVertex') }}
          </button>
          <button type="button" class="map-edit-button" :disabled="!vertices.length" @click="removeLastVertex">
            {{ t('editing.undoVertex') }}
          </button>
          <button
            type="button"
            class="map-edit-button"
            :disabled="!shapeKind || vertices.length < minimumVertices(shapeKind)"
            @click="finishDrawing"
          >{{ t('editing.finish') }}</button>
        </div>
      </section>

      <div
        v-if="mode === 'browse' && findOpen"
        :id="id + '-find'"
        class="map-editing__find"
        role="search"
      >
        <input
          ref="findInput"
          v-model="query"
          type="search"
          class="map-editing__find-input"
          :aria-label="t('editing.findLabel')"
          :placeholder="t('editing.findLabel')"
          @keydown.enter.prevent="filteredTargets[0] && chooseFromList(filteredTargets[0].target)"
        />
        <ul class="map-editing__find-list">
          <li v-for="{ target, title } in filteredTargets" :key="target.layer.id + target.key">
            <button type="button" class="map-editing__find-item" @click="chooseFromList(target)">
              <img v-if="symbolOf(target)?.image" :src="symbolOf(target)!.image" alt="" />
              <span
                v-else
                :class="target.kind === 'Point' ? 'map-edit-dot' : 'map-edit-kind map-edit-kind--' + target.kind"
                :style="{ '--kind-color': symbolOf(target)?.color, backgroundColor: target.kind === 'Point' ? symbolOf(target)?.color : undefined }"
              ></span>
              <span>
                <span class="map-editing__find-title">{{ title }}</span>
                <span class="map-editing__muted">{{ choiceLabel(target) }}</span>
              </span>
            </button>
          </li>
          <li v-if="!filteredTargets.length" class="map-editing__muted map-editing__find-empty">{{ t('editing.findEmpty') }}</li>
        </ul>
      </div>

      <section
        v-if="(mode === 'browse' && selected) || mode === 'delete'"
        ref="card"
        class="map-editing__card"
        :class="{ 'map-editing__sheet': narrow, 'map-editing__card--danger': mode === 'delete' }"
        :style="cardStyle"
        :aria-labelledby="id + '-card-title'"
        :aria-busy="busy"
      >
        <div v-if="narrow" class="map-editing__grab" aria-hidden="true"></div>
        <template v-if="mode === 'browse' && selected">
          <div class="map-editing__card-head">
            <img v-if="symbolOf(selected)?.image" :src="symbolOf(selected)!.image" alt="" class="map-editing__symbol" />
            <span
              v-else
              class="map-editing__symbol"
              :class="selected.kind === 'Point' ? 'map-edit-dot' : 'map-edit-kind map-edit-kind--' + selected.kind"
              :style="{ '--kind-color': symbolOf(selected)?.color, backgroundColor: selected.kind === 'Point' ? symbolOf(selected)?.color : undefined }"
            ></span>
            <div class="map-editing__card-text">
              <h2 :id="id + '-card-title'" ref="cardHeading" tabindex="-1" class="map-editing__title">
                {{ titleOf(selected.layer, selected.feature) }}
              </h2>
              <p class="map-editing__muted map-editing__numbers">
                {{ choiceLabel(selected) }}<template v-if="measureOf(selected.feature)"> · {{ measureOf(selected.feature) }}</template>
              </p>
            </div>
            <button
              type="button"
              class="map-edit-button map-edit-button--ghost map-edit-button--icon"
              :aria-label="t('editing.closeCard')"
              @click="selectedKey = ''; emit('clearSelection')"
            >
              <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </div>
          <p v-if="cardNotice" class="map-editing__card-status" role="status">
            <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5L19 7" /></svg>
            <span>{{ cardNotice }}</span>
            <button
              v-if="canUndo"
              type="button"
              class="map-edit-button map-edit-button--ghost map-editing__card-undo"
              @click="editor.undo"
            >{{ t('editing.undo') }}</button>
          </p>
          <div class="map-editing__actions" :class="{ 'map-editing__actions--stacked': narrow }">
            <button type="button" class="map-edit-button map-edit-button--primary" :disabled="busy" @click="startEdit('update')">
              <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" /></svg>
              {{ t('editing.editDetails') }}
            </button>
            <button
              v-if="selected.kind === 'Point'"
              type="button"
              class="map-edit-button"
              :disabled="busy || selected.feature.geometry.type !== 'Point'"
              @click="startEdit('update', 'location')"
            >
              <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M3 12h18M12 3 9 6m3-3 3 3m-3 15-3-3m3 3 3-3M3 12l3-3m-3 3 3 3m15-3-3-3m3 3-3 3" /></svg>
              {{ t('editing.move') }}
            </button>
            <button
              v-else
              type="button"
              class="map-edit-button"
              :disabled="busy || !isShapeEditable(selected.feature.geometry)"
              :aria-describedby="isShapeEditable(selected.feature.geometry) ? undefined : id + '-locked'"
              @click="startEdit('update', 'location')"
            >
              <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 18 9 7l6 8 5-9" /><rect x="2.5" y="16.5" width="3" height="3" /><rect x="7.5" y="5.5" width="3" height="3" /><rect x="13.5" y="13.5" width="3" height="3" /><rect x="18.5" y="4.5" width="3" height="3" /></svg>
              {{ t('editing.editGeometry') }}
            </button>
            <button
              type="button"
              class="map-edit-button"
              :class="{ 'map-edit-button--icon': !narrow }"
              :aria-label="narrow ? undefined : t('editing.delete')"
              :title="narrow ? undefined : t('editing.delete')"
              :disabled="busy"
              @click="startEdit('delete')"
            >
              <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" /></svg>
              <template v-if="narrow">{{ t('editing.delete') }}</template>
            </button>
          </div>
          <p
            v-if="selected.kind !== 'Point' ? !isShapeEditable(selected.feature.geometry) : selected.feature.geometry.type !== 'Point'"
            :id="id + '-locked'"
            class="map-editing__muted map-editing__note"
          >{{ t('editing.geometryLocked') }}</p>
        </template>
        <template v-else-if="mode === 'delete'">
          <h2 :id="id + '-card-title'" ref="cardHeading" tabindex="-1" class="map-editing__title">
            {{ t('editing.deleteTitle', { title: draftTitle }) }}
          </h2>
          <p class="map-editing__muted">{{ deleteText }}</p>
          <div class="map-editing__actions">
            <button type="button" class="map-edit-button map-edit-button--danger" :disabled="busy" @click="confirm">
              <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" /></svg>
              {{ busy ? t('editing.saving') : t('editing.confirmRemoval') }}
            </button>
            <button type="button" class="map-edit-button" :disabled="busy" @click="cancelDraft">{{ t('editing.keep') }}</button>
          </div>
          <p v-if="failure" class="map-editing__error" role="alert">{{ failure }}</p>
        </template>
      </section>

      <aside
        v-if="draft && draft.operation !== 'delete'"
        :hidden="mode !== 'edit'"
        ref="formPanel"
        class="map-editing__panel"
        :class="{ 'map-editing__sheet': narrow, 'map-editing__panel--cross': crossMode }"
        :aria-labelledby="id + '-form-title'"
        :aria-busy="busy"
      >
        <div v-if="narrow" class="map-editing__grab" aria-hidden="true"></div>
        <header class="map-editing__header">
          <div>
            <p class="map-editing__eyebrow">{{ t(draft.operation === 'create'
              ? draft.kind === 'LineString' ? 'editing.newLine' : draft.kind === 'Polygon' ? 'editing.newArea' : 'editing.newPoint'
              : draft.kind === 'LineString' ? 'editing.editLine' : draft.kind === 'Polygon' ? 'editing.editArea' : 'editing.editPoint') }}</p>
            <h2 :id="id + '-form-title'" ref="formHeading" tabindex="-1" class="map-editing__title">
              {{ draft.operation === 'create' ? t('editing.untitled') : draftTitle }}
            </h2>
          </div>
          <button
            type="button"
            class="map-edit-button map-edit-button--ghost map-edit-button--icon"
            :aria-label="t('editing.cancel')"
            :disabled="busy"
            @click="cancelDraft"
          >
            <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </header>
        <div v-if="draft.shapeEditable" class="map-editing__tabs" role="tablist" :aria-label="t('editing.tabsLabel')">
          <button
            v-for="name in tabs"
            :id="id + '-tab-' + name"
            :key="name"
            type="button"
            role="tab"
            class="map-editing__tab"
            :aria-selected="tab === name"
            :aria-controls="id + '-pane-' + name"
            :tabindex="tab === name ? 0 : -1"
            @click="onTabClick(name, $event)"
            @keydown="onTabKeydown"
          >
            <svg v-if="name === 'details'" class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6h14M5 12h14M5 18h9" /></svg>
            <svg v-else-if="isShape" class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 18 9 7l6 8 5-9" /></svg>
            <svg v-else class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z" /><circle cx="12" cy="10" r="2.2" /></svg>
            {{ t(name === 'details' ? 'editing.tabDetails' : isShape ? 'editing.tabGeometry' : 'editing.tabLocation') }}
            <span v-if="tabChanged(name)" class="map-editing__changed">
              <span class="visually-hidden">({{ t('editing.changedMark') }})</span>
            </span>
          </button>
        </div>
        <div class="map-editing__body">
        <fieldset :disabled="busy" class="map-editing__fieldset">
          <div
            :id="id + '-pane-details'"
            role="tabpanel"
            class="map-editing__pane"
            :aria-labelledby="draft.shapeEditable ? id + '-tab-details' : undefined"
            :hidden="tab !== 'details'"
          >
            <div ref="formContainer" class="map-editing__host-form"></div>
            <button
              v-if="!isShape && position"
              type="button"
              class="map-editing__summary"
              @click="selectTab('location'); focusLater(locationPane)"
            >
              <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z" /><circle cx="12" cy="10" r="2.2" /></svg>
              <span class="map-editing__summary-text">
                <strong>{{ t('editing.location') }}</strong>
                <span class="map-editing__numbers">{{ formatCoordinates(position[0], position[1]) }}</span>
                <span v-if="movedDistance" class="map-editing__muted">{{ movedDistance }}</span>
              </span>
              <span class="map-editing__summary-action">{{ t('editing.changeLocation') }}</span>
            </button>
            <button
              v-else-if="isShape && draft.shapeEditable && measures"
              type="button"
              class="map-editing__summary"
              @click="selectTab('location'); focusLater(locationPane)"
            >
              <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 18 9 7l6 8 5-9" /></svg>
              <span class="map-editing__summary-text">
                <strong>{{ t('editing.tabGeometry') }}</strong>
                <span class="map-editing__numbers">{{ measures.value }}</span>
                <span v-if="measures.change" class="map-editing__muted map-editing__numbers">{{ measures.change }}</span>
              </span>
              <span class="map-editing__summary-action">{{ t('editing.changeLocation') }}</span>
            </button>
            <p v-else-if="isShape" class="map-editing__muted map-editing__note">{{ t('editing.geometryLocked') }}</p>
          </div>
          <div
            v-if="draft.shapeEditable"
            :id="id + '-pane-location'"
            tabindex="-1"
            role="tabpanel"
            class="map-editing__pane"
            :aria-labelledby="id + '-tab-location'"
            :hidden="tab !== 'location'"
          >
            <template v-if="!isShape">
              <p class="map-editing__help">
                <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M3 12h18M12 3 9 6m3-3 3 3m-3 15-3-3m3 3 3-3M3 12l3-3m-3 3 3 3m15-3-3-3m3 3-3 3" /></svg>
                {{ t(crossMode ? 'editing.locationHelpCross' : 'editing.locationHelp') }}
              </p>
              <div class="map-editing__field">
                <label :for="id + '-location'">
                  {{ t('editing.location') }} <small class="map-editing__muted">{{ t('editing.locationFormat') }}</small>
                </label>
                <input
                  :id="id + '-location'"
                  :value="locationText"
                  type="text"
                  inputmode="decimal"
                  autocomplete="off"
                  spellcheck="false"
                  class="map-editing__numbers"
                  :aria-invalid="!locationValid"
                  :aria-describedby="id + '-location-hint'"
                  required
                  @input="onLocationInput"
                />
                <p :id="id + '-location-hint'" class="map-editing__hint" :class="{ 'map-editing__error': !locationValid }">
                  <template v-if="!locationValid">{{ t('editing.locationInvalid') }}</template>
                  <template v-else>
                    <template v-if="movedDistance"><strong class="map-editing__moved">{{ movedDistance }}.</strong>{{ ' ' }}</template>
                    <span class="map-editing__hint-text">{{ t('editing.locationHint') }}</span>
                  </template>
                </p>
              </div>
              <button
                v-if="locationChanged"
                type="button"
                class="map-edit-button map-edit-button--ghost map-editing__reset"
                @click="resetLocation"
              >
                <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10h11a5 5 0 0 1 0 10H9M4 10l4-4M4 10l4 4" /></svg>
                {{ t('editing.resetLocation') }}
              </button>
            </template>
            <template v-else>
              <p class="map-editing__help">
                <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 18 9 7l6 8 5-9" /></svg>
                {{ t(crossVertex ? 'editing.vertexHelpCross' : narrow ? 'editing.geometryHelpTouch' : 'editing.geometryHelp') }}
              </p>
              <div v-if="measures" class="map-editing__stats">
                <p class="map-editing__stat">
                  <span>{{ measures.label }}</span>
                  <strong class="map-editing__numbers">{{ measures.value }}</strong>
                  <span v-if="measures.change" class="map-editing__numbers">{{ measures.change }}</span>
                </p>
                <p class="map-editing__stat">
                  <span>{{ t('editing.vertices') }}</span>
                  <strong class="map-editing__numbers">{{ vertices.length }}</strong>
                  <span v-if="draft.before && originalVertices.length !== vertices.length">
                    {{ t('editing.originally', { value: originalVertices.length }) }}
                  </span>
                </p>
              </div>
              <div class="map-editing__vertex" :class="{ 'map-editing__vertex--empty': selectedVertex === undefined }">
                <div class="map-editing__vertex-head">
                  <strong>{{ selectedVertex === undefined ? t('editing.noVertexSelected') : vertexTitle }}</strong>
                  <span class="map-editing__vertex-steps">
                    <button
                      type="button"
                      class="map-edit-button map-edit-button--ghost map-edit-button--icon"
                      :aria-label="t('editing.previousVertex')"
                      :title="t('editing.previousVertex')"
                      @click="stepVertex(-1)"
                    >
                      <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6" /></svg>
                    </button>
                    <button
                      type="button"
                      class="map-edit-button map-edit-button--ghost map-edit-button--icon"
                      :aria-label="t('editing.nextVertex')"
                      :title="t('editing.nextVertex')"
                      @click="stepVertex(1)"
                    >
                      <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
                    </button>
                  </span>
                </div>
                <template v-if="selectedVertex !== undefined">
                  <div class="map-editing__field">
                    <label class="visually-hidden" :for="id + '-vertex'">{{ vertexTitle }}, {{ t('editing.locationFormat') }}</label>
                    <input
                      :id="id + '-vertex'"
                      :value="vertexText"
                      type="text"
                      inputmode="decimal"
                      autocomplete="off"
                      spellcheck="false"
                      class="map-editing__numbers"
                      :aria-invalid="!vertexValid"
                      @input="onVertexInput"
                    />
                    <p v-if="!vertexValid" class="map-editing__hint map-editing__error">{{ t('editing.locationInvalid') }}</p>
                  </div>
                  <div class="map-editing__actions">
                    <button
                      v-if="narrow"
                      type="button"
                      class="map-edit-button"
                      :class="{ 'map-edit-button--primary': crossVertex }"
                      @click="crossVertex ? stopCrossVertex() : startCrossVertex()"
                    >
                      <svg v-if="crossVertex" class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5L19 7" /></svg>
                      <svg v-else class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M3 12h18" /></svg>
                      {{ t(crossVertex ? 'editing.stopMoveUnderCross' : 'editing.moveUnderCross') }}
                    </button>
                    <button
                      type="button"
                      class="map-edit-button map-edit-button--danger-text"
                      :disabled="!editor.canDeleteVertex()"
                      @click="deleteSelectedVertex"
                    >
                      <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" /></svg>
                      {{ t('editing.deleteVertex') }}
                    </button>
                  </div>
                </template>
              </div>
              <div class="map-editing__actions">
                <button type="button" class="map-edit-button map-edit-button--ghost" :disabled="!canUndoStep" @click="undoStep">
                  <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10h11a5 5 0 0 1 0 10H9M4 10l4-4M4 10l4 4" /></svg>
                  {{ t('editing.undoStep') }}
                </button>
                <button v-if="shapeChanged" type="button" class="map-edit-button map-edit-button--ghost" @click="resetShape">
                  {{ t('editing.resetGeometry') }}
                </button>
              </div>
              <p v-if="shapeProblem" class="map-editing__error" role="alert">{{ shapeProblemText(shapeProblem) }}</p>
            </template>
          </div>
          <p v-if="geometryReady && editor.willLeaveLayers(visibleLayers)" class="map-editing__warning" role="status">
            {{ t('editing.hiddenAfterSave') }}
          </p>
          <p v-if="failure" class="map-editing__error" role="alert">{{ failure }}</p>
        </fieldset>
        </div>
        <footer class="map-editing__footer">
          <button
            type="button"
            class="map-edit-button map-edit-button--primary"
            :disabled="busy || hostFormFailed || !geometryReady || (!isShape && !locationValid)"
            @click="confirm"
          >{{ saveText }}</button>
          <button type="button" class="map-edit-button" :disabled="busy" @click="cancelDraft">{{ t('editing.cancel') }}</button>
          <span v-if="editor.intent === 'local'" class="map-editing__muted map-editing__note">{{ t('editing.savedLocallyNote') }}</span>
          <span v-else-if="editor.intent === 'proposal'" class="map-editing__muted map-editing__note">{{ t('editing.proposalOnly') }}</span>
        </footer>
      </aside>

      <div v-if="crossMode" class="map-editing__cross" :style="crossStyle" aria-hidden="true"></div>

      <div
        v-if="notice && mode === 'browse' && !cardNotice && !(narrow && selected)"
        class="map-editing__toast"
        role="status"
      >
        <span>{{ noticeText }}</span>
        <button v-if="canUndo" type="button" class="map-edit-button map-edit-button--toast" @click="editor.undo">
          {{ t('editing.undo') }}
        </button>
        <button
          type="button"
          class="map-edit-button map-edit-button--toast map-edit-button--icon"
          :aria-label="t('editing.dismiss')"
          @click="editor.dismissNotice"
        >
          <svg class="map-edit-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </div>
      <p v-if="mode === 'browse' && failure && !notice" class="map-editing__toast map-editing__toast--error" role="alert">
        {{ failure }}
      </p>
      <p class="visually-hidden" role="status" aria-live="polite">{{ announcement }}</p>
    </template>
    <div v-if="contextual && !open && notice" class="map-editing__toast map-editing__toast--proposal" role="status">
      <span>{{ noticeText }}</span>
      <button v-if="canUndo" type="button" class="map-edit-button map-edit-button--toast" @click="editor.undo">
        {{ t('editing.undo') }}
      </button>
      <button
        type="button"
        class="map-edit-button map-edit-button--toast map-edit-button--icon"
        :aria-label="t('editing.dismiss')"
        @click="editor.dismissNotice"
      >×</button>
    </div>
    <p v-else-if="contextual && !open && failure" class="map-editing__toast map-editing__toast--proposal map-editing__toast--error" role="alert">
      {{ failure }}
    </p>
  </div>
</template>
