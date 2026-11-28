import { inject, ref, type InjectionKey, type Ref } from 'vue'

import {
  englishCatalog,
  mergeRuntimeCatalog,
  validateCatalogSource,
  type MapLibreLocaleStrings,
  type RuntimeCatalog,
  type RuntimeCatalogSource,
  type UiMessageKey,
} from './catalog'

export type { UiMessageKey } from './catalog'

export const DEFAULT_LOCALE = 'en'

type LocaleLoader = () => Promise<RuntimeCatalogSource>

const localeLoaders = import.meta.glob<RuntimeCatalogSource>(
  ['./locales/*.json', '!./locales/en.json'],
  {
    import: 'default',
  },
)
const localePromises = new Map<string, Promise<RuntimeCatalog>>()

export interface RuntimeLocalization {
  readonly requestedLocale: string
  readonly effectiveLocale: string
  readonly mapLibreLocale: MapLibreLocaleStrings
  translate(key: UiMessageKey, parameters?: Readonly<Record<string, string | number>>): string
  formatPercent(value: number): string
}

export const localizationKey: InjectionKey<Ref<RuntimeLocalization>> = Symbol('map-localization')

export function createRuntimeLocalization(
  requestedLocale: string,
  catalog: RuntimeCatalog = englishCatalog,
): RuntimeLocalization {
  const normalizedLocale = normalizeLocale(requestedLocale)
  const effectiveLocale = normalizeLocale(catalog.locale)

  return {
    requestedLocale: normalizedLocale,
    effectiveLocale,
    mapLibreLocale: catalog.maplibre,
    translate(key, parameters = {}) {
      const template = catalog.ui[key] ?? englishCatalog.ui[key] ?? key
      return interpolate(template, parameters)
    },
    formatPercent(value) {
      return new Intl.NumberFormat(effectiveLocale, {
        style: 'percent',
        maximumFractionDigits: 0,
      }).format(value)
    },
  }
}

export async function loadRuntimeLocalization(requestedLocale: string): Promise<RuntimeLocalization> {
  const normalizedLocale = normalizeLocale(requestedLocale)
  const entry = findLocaleEntry(normalizedLocale)
  if (!entry || entry.locale === DEFAULT_LOCALE) {
    return createRuntimeLocalization(normalizedLocale)
  }

  let catalogPromise = localePromises.get(entry.locale)
  if (!catalogPromise) {
    catalogPromise = loadCatalog(entry)
    localePromises.set(entry.locale, catalogPromise)
  }

  const catalog = await catalogPromise
  return createRuntimeLocalization(normalizedLocale, catalog)
}

export function getBrowserLocale(): string {
  const preferredLocale =
    typeof navigator !== 'undefined'
      ? navigator.languages?.[0] ?? navigator.language
      : undefined

  if (!preferredLocale) return DEFAULT_LOCALE

  try {
    return normalizeLocale(preferredLocale)
  } catch {
    return DEFAULT_LOCALE
  }
}

export function normalizeLocale(locale: string): string {
  const normalizedLocale = locale.trim()
  if (!normalizedLocale) throw new RangeError('Locale must not be empty')

  const [canonicalLocale] = Intl.getCanonicalLocales(normalizedLocale)
  if (!canonicalLocale) throw new RangeError(`Invalid locale "${locale}"`)
  return canonicalLocale
}

export function isValidLocale(locale: string): boolean {
  try {
    normalizeLocale(locale)
    return true
  } catch {
    return false
  }
}

export function getLocaleCandidates(locale: string): readonly string[] {
  const normalizedLocale = normalizeLocale(locale)
  const baseLocale = normalizedLocale.split('-')[0] ?? normalizedLocale
  const candidates = [normalizedLocale, baseLocale, DEFAULT_LOCALE]
  return candidates.filter((candidate, index) => candidates.indexOf(candidate) === index)
}

export function resolveCatalogLocale(requestedLocale: string): string {
  const normalizedLocale = normalizeLocale(requestedLocale)
  return findLocaleEntry(normalizedLocale)?.locale ?? DEFAULT_LOCALE
}

export function useLocalization(): Ref<RuntimeLocalization> {
  return inject(
    localizationKey,
    () => ref(createRuntimeLocalization(DEFAULT_LOCALE)),
    true,
  )
}

async function loadCatalog(entry: LocaleEntry): Promise<RuntimeCatalog> {
  try {
    const source = validateCatalogSource(await entry.load(), entry.path, false)
    if (normalizeLocale(source.locale) !== entry.locale) {
      throw new Error(`${entry.path} /locale: must match the locale filename`)
    }
    return mergeRuntimeCatalog(englishCatalog, source, entry.path)
  } catch {
    return englishCatalog
  }
}

function findLocaleEntry(requestedLocale: string): LocaleEntry | undefined {
  for (const candidate of getLocaleCandidates(requestedLocale)) {
    for (const [path, load] of Object.entries(localeLoaders)) {
      const fileLocale = getLocaleFromPath(path)
      if (fileLocale === candidate) return { locale: fileLocale, path, load }
    }
  }
  return undefined
}

function getLocaleFromPath(path: string): string | undefined {
  const fileName = path.split('/').pop()?.replace(/\.json$/, '')
  if (!fileName) return undefined

  try {
    return normalizeLocale(fileName)
  } catch {
    return undefined
  }
}

interface LocaleEntry {
  readonly locale: string
  readonly path: string
  readonly load: LocaleLoader
}

function interpolate(
  template: string,
  parameters: Readonly<Record<string, string | number>>,
): string {
  return template.replace(/\{([A-Za-z0-9_-]+)\}/g, (placeholder, name: string) => {
    const value = parameters[name]
    return value === undefined ? placeholder : String(value)
  })
}
