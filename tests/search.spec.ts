import { expect, it } from 'vitest'
import { normalizeSearch, readPlaces } from '@/runtime/search'

it('matches text irrespective of case, accents or surrounding whitespace', () => {
  expect(normalizeSearch('  ŘÍČANY ')).toBe('ricany')
})

it('maps Photon extents into geographic bounds and skips invalid coordinates', () => {
  expect(readPlaces({ features: [
    { geometry: { type: 'Point', coordinates: [-98, 69] }, properties: { name: 'Island', country: 'Canada', extent: [-99, 70, -97, 68] } },
    { geometry: { type: 'Point', coordinates: [0, 100] }, properties: { name: 'Invalid' } },
  ] })).toEqual([{ title: 'Island', detail: 'Canada', point: [-98, 69], bounds: [-99, 68, -97, 70] }])
  expect(() => readPlaces({ error: 'Unavailable' })).toThrow()
})
