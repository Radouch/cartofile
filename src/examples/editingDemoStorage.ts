import { readFeatureCollection } from '../runtime/editing/featureData'
import type { EditableCollection } from '../runtime/editing/types'

// Namespace by project and schema. This is a demo adapter, not a CartoFile runtime setting.
const storageKey = 'cartofile:editing-demo:1'

export type DemoSnapshot = { collection: EditableCollection; filename: string }

export function readDemoSnapshot(storage: Storage): DemoSnapshot | undefined {
  const serialized = storage.getItem(storageKey)
  if (serialized === null) return
  const snapshot = JSON.parse(serialized) as Partial<DemoSnapshot> | null
  if (typeof snapshot?.filename !== 'string' || !snapshot.filename) {
    throw new Error('Invalid saved editing demo.')
  }
  return { filename: snapshot.filename, collection: readFeatureCollection(snapshot.collection) }
}

export function storeDemoSnapshot(storage: Storage, snapshot: DemoSnapshot): void {
  storage.setItem(storageKey, JSON.stringify(snapshot))
}

export function clearDemoSnapshot(storage: Storage): void {
  storage.removeItem(storageKey)
}
