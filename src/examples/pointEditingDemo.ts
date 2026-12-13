import 'bootstrap/dist/css/bootstrap.min.css'
import '../site.css'
import './pointEditingDemo.css'

import {
  createMap,
  type EditableCollection,
  type EditRequest,
  type EditingFormBinding,
  type EditingIntegration,
  type EditResult,
  type JsonObject,
  type MapInstance,
} from '../runtime/createMap'
import { applyFeatureChange, readFeatureCollection } from '../runtime/editing/featureData'
import { clearDemoSnapshot, readDemoSnapshot, storeDemoSnapshot } from './editingDemoStorage'

const mapContainer = document.querySelector<HTMLElement>('#editing-map')!
const workflow = document.querySelector<HTMLSelectElement>('#editing-workflow')!
if (new URLSearchParams(location.search).get('workflow') === 'proposal') workflow.value = 'proposal'
const openFile = document.querySelector<HTMLButtonElement>('#open-geojson')!
const fileInput = document.querySelector<HTMLInputElement>('#geojson-file')!
const downloadFile = document.querySelector<HTMLButtonElement>('#download-geojson')!
const resetMap = document.querySelector<HTMLButtonElement>('#reset-geojson')!
const hostMessage = document.querySelector<HTMLParagraphElement>('#host-message')!

let map: MapInstance | undefined
let localCollection: EditableCollection | undefined
let needsExport = false
let hasSavedCopy = false
let hasCustomData = false
let restoreFailed = false
let editing = false
let openingFile = false
let localFilename = 'world-edited.geojson'
const proposals = new Map<string, EditRequest>()

try {
  const stored = readDemoSnapshot(window.localStorage)
  if (stored) {
    localCollection = stored.collection
    localFilename = stored.filename
    hasSavedCopy = hasCustomData = true
  }
} catch {
  restoreFailed = true
}

function saveWorkingCopy() {
  if (!localCollection) return
  hasCustomData = true
  try {
    storeDemoSnapshot(window.localStorage, { collection: localCollection, filename: localFilename })
    hasSavedCopy = true
    needsExport = restoreFailed = false
  } catch {
    needsExport = true
    hasSavedCopy = false
  }
}
/** The category a new feature starts with, so it shows in the sample layer for its kind. */
const sampleCategory = { Point: 'city', LineString: 'circle-of-latitude', Polygon: 'lake' } as const

function updateToolbar() {
  const isLocal = workflow.value === 'local'
  workflow.disabled = editing || openingFile
  openFile.hidden = downloadFile.hidden = resetMap.hidden = !isLocal
  openFile.disabled = editing || openingFile
  downloadFile.disabled = editing || openingFile || !localCollection
  resetMap.disabled = editing || openingFile || (!hasCustomData && !restoreFailed)
}

function showWorkflowMessage() {
  hostMessage.textContent = workflow.value === 'proposal'
    ? 'Demo inbox for this session. No messages are sent. Proposals received: ' + proposals.size + '.'
    : needsExport
      ? 'Browser storage is unavailable or full. Download GeoJSON before leaving.'
      : hasSavedCopy
        ? 'Saved in this browser. Nothing was published.'
        : restoreFailed
          ? 'Could not restore a saved copy. Showing the example map.'
          : 'Saved edits stay in this browser, even after reloading.'
}

function mountSampleForm(container: HTMLElement, binding: EditingFormBinding, proposal: boolean) {
  const properties = binding.getProperties()
  const originalTitle = properties.title
  const title: JsonObject = originalTitle && typeof originalTitle === 'object' && !Array.isArray(originalTitle)
    ? { ...originalTitle }
    : typeof originalTitle === 'string' ? { en: originalTitle } : {}
  const english = addField(container, 'Name (English)', typeof title.en === 'string' ? title.en : '')
  english.required = true
  const czech = addField(container, 'Name (Czech)', typeof title.cs === 'string' ? title.cs : '')
  addChoices(container, 'Category', binding, 'category')
  const updateTitle = () => {
    const localized = { ...title }
    if (english.value.trim()) localized.en = english.value
    else delete localized.en
    if (czech.value.trim()) localized.cs = czech.value
    else delete localized.cs
    binding.setProperty('title', localized)
  }
  english.addEventListener('input', updateTitle)
  czech.addEventListener('input', updateTitle)
  if (proposal) {
    const note = addField(container, 'Note to reviewer', '')
    note.addEventListener('input', () => binding.setMetadata('note', note.value || undefined))
  }
  return {
    validate() {
      english.setCustomValidity(english.value.trim() ? '' : 'Enter an English title.')
      return english.reportValidity()
    },
    dispose() {
      container.replaceChildren()
    },
  }
}

/** Offers the layer's own values for a property, each with the symbol it gives the point on the map. */
function addChoices(container: HTMLElement, legendText: string, binding: EditingFormBinding, property: string) {
  const choices = binding.getChoices().filter((choice) => choice.property === property)
  if (!choices.length) return
  const current = binding.getProperties()[property]
  const fieldset = document.createElement('fieldset')
  fieldset.className = 'map-editing__field'
  const legend = document.createElement('legend')
  legend.textContent = legendText
  const group = document.createElement('div')
  group.className = 'map-editing__choices'
  const name = 'choice-' + property + '-' + Math.random().toString(36).slice(2)
  for (const choice of choices) {
    const label = document.createElement('label')
    label.className = 'map-editing__choice'
    const input = document.createElement('input')
    input.type = 'radio'
    input.name = name
    input.checked = choice.value === current
    input.addEventListener('change', () => binding.setProperty(property, choice.value))
    label.append(input)
    if (choice.image) {
      const image = document.createElement('img')
      image.src = choice.image
      image.alt = ''
      label.append(image)
    } else {
      const dot = document.createElement('span')
      dot.className = 'map-edit-dot'
      if (choice.color) dot.style.backgroundColor = choice.color
      label.append(dot)
    }
    label.append(choice.label)
    group.append(label)
  }
  fieldset.append(legend, group)
  container.append(fieldset)
}

function addField(container: HTMLElement, labelText: string, value: string): HTMLInputElement {
  const label = document.createElement('label')
  label.className = 'map-editing__field'
  label.append(labelText)
  const input = document.createElement('input')
  input.value = value
  label.append(input)
  container.append(label)
  return input
}

const fileIntegration: EditingIntegration = {
  intent: 'local',
  contextual: true,
  async loadSourceData(source, signal) {
    if (!localCollection) {
      const response = await fetch(source.data, { signal })
      if (!response.ok) throw new Error('Could not open the example GeoJSON.')
      const data = readFeatureCollection(await response.json())
      if (!signal.aborted) localCollection = data
    }
    return localCollection
  },
  initialProperties: ({ geometryType }) => ({ category: sampleCategory[geometryType] }),
  mountForm: (container, binding) => mountSampleForm(container, binding, false),
  async submit(request): Promise<EditResult> {
    if (!localCollection) return { status: 'rejected', message: 'Open a GeoJSON file first.' }
    // A new feature gets an ID here. Undoing a deletion brings the feature back with its old ID.
    const feature = request.operation === 'create'
      ? { ...request.after, id: request.after.id ?? 'feature-' + request.requestId }
      : request.after
    localCollection = applyFeatureChange(localCollection, request, feature)
    saveWorkingCopy()
    showWorkflowMessage()
    return { status: 'applied', scope: 'local', feature }
  },
}

const proposalIntegration: EditingIntegration = {
  intent: 'proposal',
  initialProperties: ({ geometryType }) => ({ category: sampleCategory[geometryType] }),
  mountForm: (container, binding) => mountSampleForm(container, binding, true),
  async submit(request): Promise<EditResult> {
    if (!proposals.has(request.requestId)) proposals.set(request.requestId, request)
    showWorkflowMessage()
    return { status: 'submitted', reference: request.requestId.slice(0, 8) }
  },
}

function showMap() {
  map?.dispose()
  editing = false
  clearInputAndUpdateToolbar()
  const instance = createMap(mapContainer, {
    mapDefinition: './config/maps/map-definition.json',
    profile: './config/profiles/point-editing.json',
    featureDefinition: './config/features/feature-definition.json',
    editingIntegration: workflow.value === 'proposal' ? proposalIntegration : fileIntegration,
  })
  map = instance
  instance.editing?.subscribe((event) => {
    if (event.type === 'started') editing = true
    if (event.type === 'finished') {
      editing = false
      if (event.result.status === 'applied' && event.result.scope === 'local' && hasSavedCopy) {
        instance.editing?.markChangesSaved()
      }
    }
    updateToolbar()
  })
  void instance.ready.then(() => {
    if (map === instance) updateToolbar()
  }, (error: Error) => {
    if (map === instance) hostMessage.textContent = error.message
  })
}

function clearInputAndUpdateToolbar() {
  fileInput.value = ''
  showWorkflowMessage()
  updateToolbar()
}

workflow.addEventListener('change', showMap)
openFile.addEventListener('click', () => fileInput.click())
fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0]
  if (!file) return
  // Keep the current working copy available for download before switching files.
  if (needsExport) {
    hostMessage.textContent = 'Download the current GeoJSON before opening another file.'
    fileInput.value = ''
    return
  }
  openingFile = true
  updateToolbar()
  try {
    localCollection = readFeatureCollection(JSON.parse(await file.text()))
    localFilename = file.name.replace(/\.(geojson|json)$/i, '') + '.geojson'
    saveWorkingCopy()
    showMap()
  } catch (error) {
    hostMessage.textContent = 'Could not open GeoJSON. ' + String(error)
  } finally {
    openingFile = false
    fileInput.value = ''
    updateToolbar()
  }
})

downloadFile.addEventListener('click', () => {
  if (!localCollection) return
  const blob = new Blob([JSON.stringify(localCollection, null, 2) + '\n'], { type: 'application/geo+json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = localFilename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  needsExport = false
  map?.editing?.markChangesSaved()
  hostMessage.textContent = 'GeoJSON download requested.'
})

resetMap.addEventListener('click', () => {
  if (!window.confirm('Replace this browser’s working copy with the original example map?')) return
  try {
    clearDemoSnapshot(window.localStorage)
  } catch {
    if (hasSavedCopy || restoreFailed) {
      hostMessage.textContent = 'Could not clear the saved map in this browser.'
      return
    }
  }
  localCollection = undefined
  localFilename = 'world-edited.geojson'
  needsExport = hasSavedCopy = hasCustomData = restoreFailed = false
  showMap()
  hostMessage.textContent = 'Restored the original example map.'
})

window.addEventListener('beforeunload', (event) => {
  if (!needsExport) return
  event.preventDefault()
  event.returnValue = ''
})
window.addEventListener('pagehide', (event) => { if (!event.persisted) map?.dispose() })
if (import.meta.hot) import.meta.hot.dispose(() => map?.dispose())
showMap()
