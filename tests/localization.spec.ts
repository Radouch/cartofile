import { describe, expect, it } from 'vitest'

import { resolveLocalizedLayers, resolveLocalizedText } from '@/runtime/localization/configuration'
import {
  getBrowserLocale,
  getLocaleCandidates,
  loadRuntimeLocalization,
  resolveCatalogLocale,
} from '@/runtime/localization/locale'

describe('runtime localization', () => {
  it('resolves exact, base-language, and English content fallbacks', () => {
    const value = {
      en: 'Terrain shading',
      cs: 'Stínování terénu',
      'de-DE': 'Geländeschattierung regional',
      de: 'Geländeschattierung',
    }

    expect(resolveLocalizedText(value, 'de-DE')).toBe('Geländeschattierung regional')
    expect(resolveLocalizedText(value, 'de-AT')).toBe('Geländeschattierung')
    expect(resolveLocalizedText(value, 'fr-FR')).toBe('Terrain shading')
    expect(resolveLocalizedText(value, 'cs-CZ')).toBe('Stínování terénu')
  })

  it('treats plain content strings as English', () => {
    expect(resolveLocalizedText('Base map', 'cs')).toBe('Base map')
  })

  it('keeps already-English layer objects intact while resolving localized layers', () => {
    const englishLayer = {
      id: 'base',
      title: 'Base map',
      role: 'base' as const,
      type: 'raster-xyz' as const,
      tiles: ['https://example.test/{z}/{x}/{y}.png'],
      attribution: 'Example provider',
    }
    const localizedLayer = {
      ...englishLayer,
      id: 'terrain',
      title: { en: 'Terrain shading', cs: 'Stínování terénu' },
      role: 'overlay' as const,
    }

    const layers = resolveLocalizedLayers([englishLayer, localizedLayer], 'cs')

    expect(layers[0]).toBe(englishLayer)
    expect(layers[1]?.title).toBe('Stínování terénu')
  })

  it('normalizes regional locales and selects the shared catalog', async () => {
    expect(getLocaleCandidates('cs-CZ')).toEqual(['cs-CZ', 'cs', 'en'])
    expect(resolveCatalogLocale('cs-CZ')).toBe('cs')
    expect(resolveCatalogLocale('de')).toBe('en')

    const czech = await loadRuntimeLocalization('cs-CZ')
    expect(czech.effectiveLocale).toBe('cs')
    expect(czech.translate('basemap.summary')).toBe('Podkladová mapa')
    expect(czech.translate('overlay.moveUp', { title: 'Terén' })).toContain('Terén')

    const unsupported = await loadRuntimeLocalization('de')
    expect(unsupported.requestedLocale).toBe('de')
    expect(unsupported.effectiveLocale).toBe('en')
    expect(unsupported.translate('basemap.summary')).toBe('Basemap')
  })

  it('takes the first browser language when no profile override is provided', () => {
    const originalLanguages = navigator.languages
    Object.defineProperty(navigator, 'languages', {
      configurable: true,
      value: ['cs-CZ', 'en-US'],
    })

    try {
      expect(getBrowserLocale()).toBe('cs-CZ')
    } finally {
      Object.defineProperty(navigator, 'languages', {
        configurable: true,
        value: originalLanguages,
      })
    }
  })
})
