import { computed, ref, shallowRef } from 'vue'
import type { FeatureGeometryClassV1, FeatureSelectionV1, ResolvedFeatureLayerV2 } from '../types'
import {
  applyFeatureChange,
  EDIT_RENDER_KEY,
  featureIndex,
  featureKey,
  isMercatorPosition,
  layerChoices,
  layerKinds,
  matchesLayer,
  pointSymbol,
  readFeatureCollection,
  renderFeatureCollection,
  roundCoordinate,
  type Coordinates,
} from './featureData'
import {
  geometryKind,
  isShapeEditable,
  minimumVertices,
  ringCrossesItself,
  sameVertices,
  shapeGeometry,
  shapeVertices,
  type ShapeKind,
} from './geometry'
import type {
  EditingEvent,
  EditingFormBinding,
  EditingIntegration,
  EditRequest,
  EditResult,
  GeometryFeature,
  JsonObject,
  JsonValue,
} from './types'

interface Draft {
  readonly operation: EditRequest['operation']
  readonly layer: ResolvedFeatureLayerV2
  readonly kind: FeatureGeometryClassV1
  readonly key: string | undefined
  readonly before: GeometryFeature | null
  /** False for a multi-part feature or an area with holes, whose details can change but not its shape. */
  readonly shapeEditable: boolean
  readonly binding: EditingFormBinding | undefined
}

/** What the last finished edit did, for the confirmation message on the map. */
export interface EditingNotice {
  readonly status: 'applied' | 'submitted' | 'undone'
  readonly operation: EditRequest['operation']
  readonly layer: ResolvedFeatureLayerV2
  /** The feature after the change, or before it for a deletion. */
  readonly feature: GeometryFeature
  readonly scope?: 'local' | 'published'
  readonly reference?: string
}

/** Why a line or an area cannot be saved yet. */
export type ShapeProblem = 'tooFew' | 'crossesItself'

interface LocalChange {
  readonly request: EditRequest
  readonly feature: GeometryFeature | null
  /** The feature this change first marked as changed, so undoing it unmarks the feature again. */
  readonly counted?: string
}

export type FeatureEditor = Awaited<ReturnType<typeof loadFeatureEditor>>
export type EditTarget = FeatureEditor['targets']['value'][number]

/** Map hits carry a typed editing key; search and shared URLs can carry an untyped ID. */
export function findEditTarget(targets: readonly EditTarget[], selection: FeatureSelectionV1): EditTarget | undefined {
  const exact = targets.find(({ layer, key }) => layer.id === selection.layerId && key === selection.featureId)
  if (exact || selection.linkId === undefined) return exact
  const candidates = targets.filter(({ layer, feature }) =>
    layer.id === selection.layerId && feature.id != null && String(feature.id) === selection.linkId)
  // Never guess if a string ID and numeric ID happen to serialize alike.
  return candidates.length === 1 ? candidates[0] : undefined
}

export async function loadFeatureEditor(
  layers: readonly ResolvedFeatureLayerV2[],
  integration: EditingIntegration,
  signal: AbortSignal,
  emit: (event: EditingEvent) => void,
) {
  const editableLayers = layers.filter((layer) => layerKinds(layer).length > 0)
  if (!editableLayers.length) throw new Error('Editing requires at least one layer with style rules.')
  const sources = new Map(editableLayers.map(({ source }) => [source.id, source]))
  const collections = shallowRef(new Map(await Promise.all([...sources.values()].map(async (source) => {
    let data: unknown = await integration.loadSourceData?.(source, signal)
    if (data === undefined) {
      const response = await fetch(source.data, { signal })
      if (!response.ok) throw new Error(source.data + ': HTTP ' + response.status)
      data = await response.json()
    }
    try {
      return [source.id, structuredClone(readFeatureCollection(data))] as const
    } catch (error) {
      throw new Error(source.data + ': ' + errorMessage(error), { cause: error })
    }
  }))))
  const draft = shallowRef<Draft>()
  // While a feature is being changed, the map draws it with editing handles instead.
  // A multi-part feature keeps its own drawing, since only its details change.
  const hiddenKey = computed(() => draft.value?.operation === 'update' && draft.value.shapeEditable ? draft.value.key : undefined)
  const rendered = computed(() => new Map([...collections.value].map(([id, data]) => {
    const key = hiddenKey.value
    const visible = key ? { ...data, features: data.features.filter((feature) => featureKey(feature.id) !== key) } : data
    return [id, renderFeatureCollection(visible)]
  })))
  const targets = computed(() => editableLayers.flatMap((layer) => {
    const collection = collections.value.get(layer.source.id)!
    return [...featureIndex(collection)].filter(([, feature]) => matchesLayer(feature, layer))
      .map(([key, feature]) => ({ key, layer, feature, kind: geometryKind(feature.geometry)! }))
  }))
  /** What a person can add: each layer with each kind of geometry it has style rules for. */
  const additions = editableLayers.flatMap((layer) => layerKinds(layer).map((kind) => ({ layer, kind })))
  const longitude = ref('')
  const latitude = ref('')
  /** The vertices of the line or area being edited or drawn. An area's ring does not repeat its first vertex. */
  const vertices = shallowRef<readonly Coordinates[]>([])
  /** Earlier vertex lists, so a person can go back one step at a time. */
  const history = shallowRef<readonly (readonly Coordinates[])[]>([])
  const picking = ref(false)
  const busy = ref(false)
  const failure = ref('')
  const result = shallowRef<Exclude<EditResult, { status: 'rejected' }>>()
  const notice = shallowRef<EditingNotice>()
  const lastChange = shallowRef<LocalChange>()
  /** The features changed in the local copy since the host last saved it, so several edits of one feature count once. */
  const changedFeatures = shallowRef<ReadonlySet<string>>(new Set())
  const changeCount = computed(() => changedFeatures.value.size)
  const properties = shallowRef<GeometryFeature['properties']>(null)
  let lastRequest: EditRequest | undefined
  /** The message that was showing when the draft started, so cancelling brings it and its Undo back. */
  let noticeBeforeDraft: EditingNotice | undefined
  /** The vertices before a change that is still going on, such as a drag. */
  let stepStart: readonly Coordinates[] | undefined
  let metadata: JsonObject = {}

  const shapeKind = computed<ShapeKind | undefined>(() => {
    const kind = draft.value?.kind
    return kind === 'LineString' || kind === 'Polygon' ? kind : undefined
  })
  const position = computed<Coordinates | undefined>(() => {
    if (!draft.value || draft.value.kind !== 'Point' || draft.value.operation === 'delete' ||
        !longitude.value.trim() || !latitude.value.trim()) return
    const lng = Number(longitude.value)
    const lat = Number(latitude.value)
    if (isMercatorPosition(lng, lat)) return [lng, lat]
  })
  /** The vertices the line or area had before editing. */
  const originalVertices = computed<readonly Coordinates[]>(() => {
    const geometry = draft.value?.before?.geometry
    return geometry && isShapeEditable(geometry) ? shapeVertices(geometry) : []
  })
  const shapeProblem = computed<ShapeProblem | undefined>(() => {
    const kind = shapeKind.value
    if (!kind || !draft.value?.shapeEditable || draft.value.operation === 'delete') return undefined
    const distinct = vertices.value.filter((vertex, index, all) =>
      index === 0 || vertex[0] !== all[index - 1]![0] || vertex[1] !== all[index - 1]![1])
    if (distinct.length < minimumVertices(kind)) return 'tooFew'
    if (kind === 'Polygon' && ringCrossesItself(vertices.value)) return 'crossesItself'
    return undefined
  })
  const shapeChanged = computed(() => !!shapeKind.value && !!draft.value?.before && draft.value.shapeEditable &&
    !sameVertices(vertices.value, originalVertices.value))
  /** True when the geometry can be saved: a point on the map, or a valid line or area. */
  const geometryReady = computed(() => {
    const current = draft.value
    if (!current || current.operation === 'delete') return false
    if (current.kind === 'Point') return !!position.value
    if (!current.shapeEditable) return true
    return !picking.value && !shapeProblem.value
  })
  const canUndo = computed(() => !!lastChange.value && !draft.value && !busy.value)
  /** True while a change goes on, such as a drag, so Back one step is offered during it too. */
  const pendingStep = ref(false)
  const canUndoStep = computed(() => (history.value.length > 0 || pendingStep.value) && !busy.value)
  /** The symbol or color the feature gets with its current properties, so the edited feature looks like the real one. */
  const symbol = computed(() => draft.value ? pointSymbol(draft.value.layer, properties.value, draft.value.kind) : undefined)
  /** True when the form changed any property of the feature being edited. */
  const detailsChanged = computed(() => {
    const before = draft.value?.before
    if (!draft.value || draft.value.operation === 'delete' || !before) return false
    return !sameJson(before.properties ?? {}, properties.value ?? {})
  })

  function begin(operation: EditRequest['operation'], layerId: string, key?: string, kind: FeatureGeometryClassV1 = 'Point') {
    if (draft.value || signal.aborted) return
    const layer = editableLayers.find((item) => item.id === layerId)
    if (!layer) return
    const target = targets.value.find((item) => item.layer.id === layerId && item.key === key)
    if (operation !== 'create' && !target) return
    if (operation === 'create' && !layerKinds(layer).includes(kind)) return
    const before = operation === 'create' ? null : structuredClone(target!.feature)
    const draftKind = target?.kind ?? kind
    try {
      properties.value = before
        ? structuredClone(before.properties)
        : structuredClone(integration.initialProperties?.({ layerId, sourceId: layer.source.id, geometryType: draftKind }) ?? {})
    } catch (error) {
      reportFailure(errorMessage(error))
      return
    }
    metadata = {}
    lastRequest = undefined
    failure.value = ''
    result.value = undefined
    noticeBeforeDraft = notice.value
    notice.value = undefined
    const point = before?.geometry.type === 'Point' ? before.geometry.coordinates : undefined
    longitude.value = point ? String(point[0]) : ''
    latitude.value = point ? String(point[1]) : ''
    vertices.value = before && isShapeEditable(before.geometry) ? shapeVertices(before.geometry) : []
    history.value = []
    stepStart = undefined
    pendingStep.value = false
    const choices = layerChoices(layer, draftKind)
    const next: Draft = {
      operation, layer, before, key: target?.key, kind: draftKind,
      shapeEditable: !before || before.geometry.type === 'Point' || isShapeEditable(before.geometry),
      binding: operation === 'delete' ? undefined : {
        operation, layerId, featureId: before?.id, geometryType: draftKind,
        getProperties: () => draft.value === next ? structuredClone(properties.value ?? {}) : {},
        setProperty(key, value) {
          if (draft.value !== next || busy.value || key === EDIT_RENDER_KEY) return
          properties.value = changeField(properties.value ?? {}, key, value)
        },
        setMetadata(key, value) {
          if (draft.value === next && !busy.value) metadata = changeField(metadata, key, value)
        },
        getChoices: () => structuredClone(choices),
      },
    }
    draft.value = next
    emit({ type: 'started', operation })
  }

  /** Keeps a position on the map: wraps the longitude and rounds to 5 decimals. Returns undefined outside the map's range. */
  function normalizePosition([lng, lat]: Coordinates): Coordinates | undefined {
    const wrapped = lng >= -180 && lng <= 180 ? lng : ((lng + 180) % 360 + 360) % 360 - 180
    if (!isMercatorPosition(wrapped, lat)) return undefined
    return [roundCoordinate(wrapped), roundCoordinate(lat)]
  }

  /** Moves the draft point, for example while its marker is dragged. Returns false outside the map's range. */
  function setPosition(coordinates: Coordinates): boolean {
    const current = draft.value
    if (!current || current.kind !== 'Point' || current.operation === 'delete' || busy.value) return false
    const next = normalizePosition(coordinates)
    if (!next) return false
    longitude.value = String(next[0])
    latitude.value = String(next[1])
    return true
  }

  function choosePosition(coordinates: Coordinates): boolean {
    if (!draft.value) return false
    if (picking.value && setPosition(coordinates)) picking.value = false
    return true
  }

  function canChangeShape(): boolean {
    const current = draft.value
    return !!current && !!shapeKind.value && current.shapeEditable && current.operation !== 'delete' && !busy.value
  }

  /**
   * Replaces the vertices of the line or area. While a change goes on, such as a drag, pass final false,
   * and true at its end, so going back one step undoes the whole drag.
   */
  function setVertices(next: readonly Coordinates[], final = true): boolean {
    if (!canChangeShape()) return false
    const normalized: Coordinates[] = []
    const current = vertices.value
    const added = next.length - current.length
    for (const [index, vertex] of next.entries()) {
      // A vertex nobody moved keeps its exact coordinates, although the map hands it back rounded.
      const position = [current[index], current[index - added]].find((kept) => kept &&
        Math.abs(kept[0] - vertex[0]) <= 1e-9 && Math.abs(kept[1] - vertex[1]) <= 1e-9) ?? normalizePosition(vertex)
      if (!position) return false
      normalized.push(position)
    }
    stepStart ??= vertices.value
    vertices.value = normalized
    if (final) {
      if (!sameVertices(stepStart, normalized) && !picking.value) history.value = [...history.value, stepStart]
      stepStart = undefined
    }
    pendingStep.value = !!stepStart && !picking.value
    return true
  }

  function moveVertex(index: number, coordinates: Coordinates, final = true): boolean {
    if (index < 0 || index >= vertices.value.length) return false
    const next = vertices.value.slice()
    next[index] = coordinates
    return setVertices(next, final)
  }

  function canDeleteVertex(): boolean {
    const kind = shapeKind.value
    return !!kind && canChangeShape() && vertices.value.length > minimumVertices(kind)
  }

  function deleteVertex(index: number): boolean {
    if (!canDeleteVertex() || index < 0 || index >= vertices.value.length) return false
    return setVertices(vertices.value.filter((_, item) => item !== index))
  }

  /** Adds a vertex at the end while a new line or area is drawn. */
  function addVertex(coordinates: Coordinates): boolean {
    if (!picking.value || !canChangeShape()) return false
    return setVertices([...vertices.value, coordinates])
  }

  function removeLastVertex(): boolean {
    if (!picking.value || !canChangeShape() || !vertices.value.length) return false
    return setVertices(vertices.value.slice(0, -1))
  }

  /** Ends drawing when the new line or area is valid. Returns the problem otherwise. */
  function finishDrawing(): ShapeProblem | undefined {
    if (!picking.value || !shapeKind.value) return undefined
    picking.value = false
    const problem = shapeProblem.value
    if (problem) picking.value = true
    else history.value = []
    return problem
  }

  function undoStep() {
    if (!canChangeShape()) return
    // A change still going on, such as a few quick arrow presses, is the step to undo first.
    if (stepStart && !sameVertices(stepStart, vertices.value)) {
      vertices.value = stepStart
      stepStart = undefined
      pendingStep.value = false
      return
    }
    if (!canUndoStep.value) return
    const previous = history.value[history.value.length - 1]!
    history.value = history.value.slice(0, -1)
    stepStart = undefined
    pendingStep.value = false
    vertices.value = previous
  }

  function resetShape() {
    if (!shapeChanged.value || !canChangeShape()) return
    setVertices(originalVertices.value)
  }

  function buildFeature(): GeometryFeature | undefined {
    const current = draft.value
    if (!current) return
    const before = current.before
    let geometry: GeometryFeature['geometry'] | undefined
    if (current.kind === 'Point') {
      const coordinates = position.value
      if (!coordinates) return
      const old = before?.geometry.type === 'Point' ? before.geometry : undefined
      geometry = old && coordinates[0] === old.coordinates[0] && coordinates[1] === old.coordinates[1]
        ? old
        : { ...old, type: 'Point', coordinates: [...coordinates, ...old?.coordinates.slice(2) ?? []] }
    } else if (!current.shapeEditable || before && !shapeChanged.value) {
      geometry = before?.geometry
    } else if (shapeKind.value && !shapeProblem.value) {
      geometry = shapeGeometry(shapeKind.value, vertices.value)
    }
    if (!geometry) return
    if (!before) return { type: 'Feature', properties: properties.value, geometry }
    if (geometry === before.geometry) return { ...before, properties: properties.value }
    const changed = { ...geometry }
    const feature = { ...before, properties: properties.value, geometry: changed }
    delete changed.bbox
    delete feature.bbox
    return feature
  }

  function willLeaveLayers(visibleLayers: readonly ResolvedFeatureLayerV2[]): boolean {
    const feature = buildFeature()
    return !!feature && !visibleLayers.some((layer) =>
      layer.source.id === draft.value?.layer.source.id && matchesLayer(feature, layer),
    )
  }

  function reportFailure(message: string) {
    failure.value = message
    emit({ type: 'failed', message })
  }

  async function submit() {
    const current = draft.value
    if (!current || busy.value || signal.aborted) return
    const after = buildFeature()
    const common = {
      layerId: current.layer.id, sourceId: current.layer.source.id, metadata,
      requestId: lastRequest?.requestId ?? newRequestId(),
    }
    let request: EditRequest
    if (current.operation === 'delete' && current.before) {
      request = { ...common, operation: 'delete', before: current.before, after: null }
    } else if (current.operation === 'update' && current.before && after) {
      request = { ...common, operation: 'update', before: current.before, after }
    } else if (current.operation === 'create' && after) {
      request = { ...common, operation: 'create', before: null, after }
    } else {
      return
    }
    if (lastRequest && JSON.stringify(request) !== JSON.stringify(lastRequest)) {
      request = { ...request, requestId: newRequestId() }
    }
    lastRequest = structuredClone(request)
    busy.value = true
    picking.value = false
    failure.value = ''
    try {
      const response = await integration.submit(structuredClone(request), signal)
      if (signal.aborted) return
      if (response.status === 'rejected') {
        lastRequest = undefined
        reportFailure(response.message)
        return
      }
      if (response.status === 'applied') {
        if (response.scope !== 'local' && response.scope !== 'published') {
          throw new Error('The integration did not say where the change was applied.')
        }
        const updated = applyFeatureChange(collections.value.get(request.sourceId)!, request, structuredClone(response.feature))
        collections.value = new Map(collections.value).set(request.sourceId, updated)
      } else if (response.status !== 'submitted') {
        throw new Error('The integration returned an unknown result.')
      }
      result.value = response
      draft.value = undefined
      notice.value = {
        status: response.status, operation: request.operation, layer: current.layer,
        feature: structuredClone(response.status === 'applied' && response.feature ? response.feature : (request.after ?? request.before)!),
        ...(response.status === 'applied' ? { scope: response.scope } : { reference: response.reference }),
      }
      // Only changes kept in the host's working copy can be taken back. Published data stays as it is.
      noticeBeforeDraft = undefined
      if (response.status === 'applied' && response.scope === 'local') {
        const changed = changedFeatureKey(request.sourceId, response.feature ?? request.before)
        const counted = changed && !changedFeatures.value.has(changed) ? changed : undefined
        if (counted) changedFeatures.value = new Set(changedFeatures.value).add(counted)
        lastChange.value = { request, feature: structuredClone(response.feature), counted }
      } else {
        lastChange.value = undefined
      }
      emit({ type: 'finished', result: response })
    } catch (error) {
      if (!signal.aborted) reportFailure(errorMessage(error))
    } finally {
      busy.value = false
    }
  }

  /** Sends the opposite of the last local change to the host, which restores the previous feature. */
  async function undo() {
    const change = lastChange.value
    if (!change || draft.value || busy.value || signal.aborted) return
    const { request, feature } = change
    const common = {
      layerId: request.layerId, sourceId: request.sourceId,
      requestId: newRequestId(), metadata: { undoes: request.requestId },
    }
    let inverse: EditRequest
    if (request.operation === 'create' && feature) {
      inverse = { ...common, operation: 'delete', before: feature, after: null }
    } else if (request.operation === 'update' && feature) {
      inverse = { ...common, operation: 'update', before: feature, after: request.before }
    } else if (request.operation === 'delete') {
      inverse = { ...common, operation: 'create', before: null, after: request.before }
    } else {
      return
    }
    const layer = editableLayers.find((item) => item.id === request.layerId)!
    busy.value = true
    failure.value = ''
    emit({ type: 'started', operation: inverse.operation })
    try {
      const response = await integration.submit(structuredClone(inverse), signal)
      if (signal.aborted) return
      if (response.status !== 'applied' || response.scope !== 'local') {
        reportFailure(response.status === 'rejected' ? response.message : 'The change could not be undone.')
        emit({ type: 'finished', result: { status: 'cancelled' } })
        return
      }
      const updated = applyFeatureChange(collections.value.get(inverse.sourceId)!, inverse, structuredClone(response.feature))
      collections.value = new Map(collections.value).set(inverse.sourceId, updated)
      lastChange.value = undefined
      if (change.counted) {
        const remaining = new Set(changedFeatures.value)
        remaining.delete(change.counted)
        changedFeatures.value = remaining
      }
      result.value = undefined
      notice.value = {
        status: 'undone', operation: request.operation, layer,
        feature: structuredClone((request.operation === 'delete' ? request.before : feature)!),
      }
      emit({ type: 'finished', result: response })
    } catch (error) {
      if (!signal.aborted) {
        reportFailure(errorMessage(error))
        emit({ type: 'finished', result: { status: 'cancelled' } })
      }
    } finally {
      busy.value = false
    }
  }

  function cancel() {
    if (!draft.value || busy.value) return
    picking.value = false
    draft.value = undefined
    vertices.value = []
    history.value = []
    stepStart = undefined
    pendingStep.value = false
    failure.value = ''
    notice.value = noticeBeforeDraft
    noticeBeforeDraft = undefined
    emit({ type: 'finished', result: { status: 'cancelled' } })
  }

  function dismissNotice() {
    notice.value = undefined
  }

  function markChangesSaved() {
    changedFeatures.value = new Set()
  }

  return {
    intent: integration.intent, contextual: integration.intent === 'proposal' || integration.contextual === true,
    mountForm: integration.mountForm?.bind(integration),
    layers: editableLayers, additions, targets, rendered, draft, longitude, latitude, picking, position, busy, failure,
    result, notice, changeCount, canUndo, symbol, detailsChanged,
    shapeKind, vertices, originalVertices, shapeProblem, shapeChanged, geometryReady, canUndoStep,
    begin, setPosition, choosePosition, willLeaveLayers, submit, cancel, undo, dismissNotice, markChangesSaved,
    setVertices, moveVertex, canDeleteVertex, deleteVertex, addVertex, removeLastVertex, finishDrawing, undoStep,
    resetShape, reportFailure,
  }
}

function changedFeatureKey(sourceId: string, feature: GeometryFeature | null | undefined): string | undefined {
  const key = featureKey(feature?.id)
  return key ? JSON.stringify([sourceId, key]) : undefined
}

function sameJson(left: JsonValue | undefined, right: JsonValue | undefined): boolean {
  if (left === right) return true
  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) return false
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length &&
      left.every((item, index) => sameJson(item, right[index]))
  }
  const keys = Object.keys(left).filter((key) => left[key] !== undefined)
  const otherKeys = Object.keys(right).filter((key) => right[key] !== undefined)
  return keys.length === otherKeys.length && keys.every((key) => sameJson(left[key], right[key]))
}

function changeField(
  fields: JsonObject,
  key: string,
  value: JsonValue | undefined,
): JsonObject {
  const next = { ...fields }
  if (value === undefined) delete next[key]
  else Object.defineProperty(next, key, { value: structuredClone(value), enumerable: true, configurable: true, writable: true })
  return next
}

function newRequestId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
