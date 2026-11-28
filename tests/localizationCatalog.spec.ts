// @vitest-environment node

import { readdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  englishCatalog,
  mergeRuntimeCatalog,
  RuntimeCatalogConfigurationError,
  validateCatalogSource,
} from '@/runtime/localization/catalog'

const localesDirectory = fileURLToPath(
  new URL('../src/runtime/localization/locales/', import.meta.url),
)

describe('runtime locale catalogs', () => {
  it('validates every checked-in JSON catalog', async () => {
    const files = (await readdir(localesDirectory)).filter((file) => file.endsWith('.json'))

    expect(files).toContain('en.json')
    expect(files).toContain('cs.json')

    const normalizedFileLocales = new Set<string>()
    for (const file of files) {
      const source = JSON.parse(await readFile(`${localesDirectory}/${file}`, 'utf8'))
      const validated = validateCatalogSource(source, `locales/${file}`, file === 'en.json')
      const merged = mergeRuntimeCatalog(englishCatalog, validated, `locales/${file}`)
      const fileLocale = file.replace(/\.json$/, '')
      const normalizedFileLocale = Intl.getCanonicalLocales(fileLocale)[0]

      expect(normalizedFileLocale).toBeDefined()
      expect(normalizedFileLocales.has(normalizedFileLocale!)).toBe(false)
      normalizedFileLocales.add(normalizedFileLocale!)
      expect(Intl.getCanonicalLocales(validated.locale)[0]).toBe(normalizedFileLocale)
      expect(merged.locale).toBe(source.locale)
      expect(Object.keys(merged.ui)).toEqual(Object.keys(englishCatalog.ui))
      expect(Object.keys(merged.maplibre)).toEqual(Object.keys(englishCatalog.maplibre))
    }
  })

  it('keeps every checked-in catalog complete, so no English text leaks into a translated UI', async () => {
    const files = (await readdir(localesDirectory)).filter(
      (file) => file.endsWith('.json') && file !== 'en.json',
    )

    for (const file of files) {
      const source = JSON.parse(await readFile(`${localesDirectory}/${file}`, 'utf8'))
      const missingUi = Object.keys(englishCatalog.ui).filter((key) => !(key in (source.ui ?? {})))
      const missingMapLibre = Object.keys(englishCatalog.maplibre).filter(
        (key) => !(key in (source.maplibre ?? {})),
      )

      expect({ file, missing: [...missingUi, ...missingMapLibre] }).toEqual({ file, missing: [] })
    }
  })

  it('allows partial non-English catalogs and fills missing messages from English', () => {
    const source = validateCatalogSource(
      {
        locale: 'de',
        ui: { 'basemap.summary': 'Grundkarte' },
      },
      'locales/de.json',
      false,
    )
    const merged = mergeRuntimeCatalog(englishCatalog, source, 'locales/de.json')

    expect(merged.ui['basemap.summary']).toBe('Grundkarte')
    expect(merged.ui['overlay.opacity']).toBe(englishCatalog.ui['overlay.opacity'])
    expect(merged.maplibre['CooperativeGesturesHandler.MobileHelpText']).toBe(
      englishCatalog.maplibre['CooperativeGesturesHandler.MobileHelpText'],
    )
  })

  it('rejects unknown keys, incomplete English, and placeholder mismatches', () => {
    expect(() =>
      validateCatalogSource(
        { locale: 'de', ui: { unknown: 'Unknown' } },
        'locales/de.json',
        false,
      ),
    ).toThrow(RuntimeCatalogConfigurationError)

    expect(() =>
      validateCatalogSource(
        { locale: 'en', ui: { 'basemap.summary': 'Basemap' }, maplibre: {} },
        'locales/en.json',
        true,
      ),
    ).toThrow('/ui/map.interactive')

    const source = validateCatalogSource(
      { locale: 'de', ui: { 'overlay.moveUp': 'Nach oben' } },
      'locales/de.json',
      false,
    )
    expect(() => mergeRuntimeCatalog(englishCatalog, source, 'locales/de.json')).toThrow(
      '/ui/overlay.moveUp',
    )
  })

  it('rejects malformed locale values and non-string messages', () => {
    expect(() =>
      validateCatalogSource({ locale: 'de_DE', ui: {} }, 'locales/de_DE.json', false),
    ).toThrow('/locale')

    expect(() =>
      validateCatalogSource(
        { locale: 'de', ui: { 'basemap.summary': 42 } },
        'locales/de.json',
        false,
      ),
    ).toThrow('/ui/basemap.summary')
  })
})
