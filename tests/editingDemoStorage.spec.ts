import { beforeEach, describe, expect, it } from 'vitest'

import { clearDemoSnapshot, readDemoSnapshot, storeDemoSnapshot } from '../src/examples/editingDemoStorage'
import type { DemoSnapshot } from '../src/examples/editingDemoStorage'

const edited: DemoSnapshot = {
  filename: 'my-map.geojson',
  collection: {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature', id: 'my-point', geometry: { type: 'Point', coordinates: [14.4, 50.1] },
      properties: { title: { en: 'My edited point' } },
    }],
  },
}
describe('editing demo browser storage', () => {
  beforeEach(() => localStorage.clear())

  it('restores a full working copy, with feature IDs and filename', () => {
    expect(readDemoSnapshot(localStorage)).toBeUndefined()
    storeDemoSnapshot(localStorage, edited)
    expect(readDemoSnapshot(localStorage)).toEqual(edited)
    expect(readDemoSnapshot(sessionStorage)).toBeUndefined()
  })

  it('clears only the saved editing demo', () => {
    localStorage.setItem('different-site-feature', 'keep')
    storeDemoSnapshot(localStorage, edited)
    clearDemoSnapshot(localStorage)
    expect(readDemoSnapshot(localStorage)).toBeUndefined()
    expect(localStorage.getItem('different-site-feature')).toBe('keep')
  })

  it('rejects invalid stored data so the demo can fall back to the example', () => {
    storeDemoSnapshot(localStorage, edited)
    const key = localStorage.key(0)!
    localStorage.setItem(key, JSON.stringify({ filename: 'a.geojson', collection: { type: 'Point' } }))
    expect(() => readDemoSnapshot(localStorage)).toThrow()
  })
})
