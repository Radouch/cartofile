import { afterEach, expect, it, vi } from 'vitest'

import { readMapUrl, restoreLinkedFeature, writeMapUrl } from '@/runtime/mapUrl'
import type { ResolvedFeatureLayerV2 } from '@/runtime/types'

afterEach(() => vi.unstubAllGlobals())

it('round trips a view, a stable object and current layers without removing host parameters', () => {
  const url = new URL('https://example.test/2027/?lang=en#intro')
  const feature = { layerId: 'wrecks', id: 'Erebus / 5', anchor: [-100, 68] as const }
  const layers = { base: 'osm', overlays: [], features: ['wrecks'] }
  const updated = writeMapUrl(url, {
    view: { center: [260, 68.12345671], zoom: 8.1234, projection: 'mercator' },
    feature,
    layers,
  })
  expect(readMapUrl(updated)).toEqual({
    view: { center: [-100, 68.123457], zoom: 8.123, projection: 'mercator' },
    feature,
    layers,
  })
  expect(updated.searchParams.get('lang')).toBe('en')
  expect(updated.hash).toBe('#intro')
  expect(url.search).toBe('?lang=en')
  const closed = writeMapUrl(updated, { ...readMapUrl(updated), feature: undefined })
  expect(closed.searchParams.has('cf-feature')).toBe(false)
  expect(readMapUrl(closed).view).toEqual(readMapUrl(updated).view)
})

it('keeps the state of the grid only when it is given', () => {
  const url = new URL('https://example.test/')
  const shown = writeMapUrl(url, { grid: true })
  expect(readMapUrl(shown).grid).toBe(true)
  expect(readMapUrl(writeMapUrl(url, { grid: false })).grid).toBe(false)
  expect(writeMapUrl(shown, {}).href).toBe(url.href)
  expect(readMapUrl(new URL('https://example.test/?cf-grid=maybe')).grid).toBeUndefined()
})

it('does not trust malformed URL values and accepts a globe view near a pole', () => {
  const url = new URL('https://example.test/?cf-view=[0,89,20,"mercator"]&cf-feature=broken&cf-layers=["base",null,[]]')
  expect(readMapUrl(url)).toEqual({ view: undefined, feature: undefined, layers: undefined })
  url.searchParams.set('cf-view', '[0,89,20,"globe"]')
  expect(readMapUrl(url).view).toEqual({ center: [0, 89], zoom: 20, projection: 'globe' })
})

it('restores a unique, styled object by stable id and not by a search title', async () => {
  const layer = {
    id: 'wrecks',
    source: { data: 'https://example.test/data.geojson' },
    styles: [{ geometry: 'Point', match: { property: 'kind', values: ['wreck'] } }],
  } as unknown as ResolvedFeatureLayerV2
  const wreck = {
    type: 'Feature', id: '5',
    geometry: { type: 'Point', coordinates: [-100, 68] },
    properties: { kind: 'wreck', title: 'Erebus' },
  }
  const result = () => restoreLinkedFeature([layer], { layerId: 'wrecks', id: '5' }, new AbortController().signal)
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  const reply = (features: unknown[]) => new Response(JSON.stringify({ type: 'FeatureCollection', features }))
  fetchMock.mockResolvedValueOnce(reply([wreck, { ...wreck, properties: { kind: 'other' } }]))
  expect(await result()).toMatchObject({ linkId: '5', featureId: '5', anchor: [-100, 68], properties: wreck.properties })
  fetchMock.mockResolvedValueOnce(reply([wreck, wreck]))
  expect(await result()).toBeUndefined()
})
