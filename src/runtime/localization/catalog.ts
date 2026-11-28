import englishCatalogSource from './locales/en.json'

export interface MapLibreLocaleStrings {
  readonly [key: string]: string
  readonly 'CooperativeGesturesHandler.WindowsHelpText': string
  readonly 'CooperativeGesturesHandler.MacHelpText': string
  readonly 'CooperativeGesturesHandler.MobileHelpText': string
}

export type UiMessageKey = keyof typeof englishCatalogSource.ui

export interface RuntimeCatalogSource {
  readonly locale: string
  readonly ui?: Readonly<Record<string, unknown>>
  readonly maplibre?: Readonly<Record<string, unknown>>
}

export interface RuntimeCatalog {
  readonly locale: string
  readonly ui: Record<UiMessageKey, string>
  readonly maplibre: MapLibreLocaleStrings
}

export class RuntimeCatalogConfigurationError extends Error {
  constructor(
    readonly resourcePath: string,
    readonly configurationPath: string,
    message: string,
  ) {
    super(`${resourcePath} ${configurationPath}: ${message}`)
    this.name = 'RuntimeCatalogConfigurationError'
  }
}

const uiMessageKeys = Object.keys(englishCatalogSource.ui) as UiMessageKey[]
const mapLibreMessageKeys = [
  'CooperativeGesturesHandler.WindowsHelpText',
  'CooperativeGesturesHandler.MacHelpText',
  'CooperativeGesturesHandler.MobileHelpText',
] as const

const validatedEnglishCatalog = validateCatalogSource(englishCatalogSource, './locales/en.json', true)

export const englishCatalog: RuntimeCatalog = {
  locale: validatedEnglishCatalog.locale,
  ui: validatedEnglishCatalog.ui as Record<UiMessageKey, string>,
  maplibre: validatedEnglishCatalog.maplibre as MapLibreLocaleStrings,
}

export function validateCatalogSource(
  source: unknown,
  resourcePath: string,
  requireComplete: boolean,
): RuntimeCatalogSource {
  if (!isRecord(source)) fail(resourcePath, '/', 'must be an object')

  assertAllowedKeys(source, ['locale', 'ui', 'maplibre'], resourcePath, '/')

  if (typeof source.locale !== 'string' || source.locale.trim() === '') {
    fail(resourcePath, '/locale', 'must be a non-empty locale tag')
  }
  validateLocaleTag(source.locale, resourcePath, '/locale')

  const ui = validateMessages(source.ui, uiMessageKeys, resourcePath, '/ui', requireComplete)
  const maplibre = validateMessages(
    source.maplibre,
    mapLibreMessageKeys,
    resourcePath,
    '/maplibre',
    requireComplete,
  )

  return {
    locale: source.locale,
    ...(ui ? { ui } : {}),
    ...(maplibre ? { maplibre } : {}),
  }
}

export function mergeRuntimeCatalog(
  fallback: RuntimeCatalog,
  source: RuntimeCatalogSource,
  resourcePath: string,
): RuntimeCatalog {
  const ui = {
    ...fallback.ui,
    ...source.ui,
  } as Record<UiMessageKey, string>
  const maplibre = {
    ...fallback.maplibre,
    ...source.maplibre,
  } as MapLibreLocaleStrings

  for (const key of Object.keys(source.ui ?? {}) as UiMessageKey[]) {
    validatePlaceholders(fallback.ui[key], ui[key], resourcePath, `/ui/${key}`)
  }
  for (const key of mapLibreMessageKeys) {
    if (source.maplibre?.[key] !== undefined) {
      validatePlaceholders(fallback.maplibre[key], maplibre[key], resourcePath, `/maplibre/${key}`)
    }
  }

  return {
    locale: source.locale,
    ui,
    maplibre,
  }
}

function validateMessages(
  value: unknown,
  allowedKeys: readonly string[],
  resourcePath: string,
  configurationPath: string,
  requireComplete: boolean,
): Readonly<Record<string, unknown>> | undefined {
  if (value === undefined) {
    if (requireComplete) fail(resourcePath, configurationPath, 'is required')
    return undefined
  }
  if (!isRecord(value)) fail(resourcePath, configurationPath, 'must be an object')

  assertAllowedKeys(value, allowedKeys, resourcePath, configurationPath)
  if (requireComplete) {
    for (const key of allowedKeys) {
      if (!(key in value)) fail(resourcePath, `${configurationPath}/${key}`, 'is required')
    }
  }

  for (const [key, message] of Object.entries(value)) {
    if (typeof message !== 'string' || message.trim() === '') {
      fail(resourcePath, `${configurationPath}/${key}`, 'must be a non-empty string')
    }
  }

  return value
}

function validateLocaleTag(locale: string, resourcePath: string, configurationPath: string): void {
  try {
    if (!Intl.getCanonicalLocales(locale)[0]) throw new RangeError('empty locale')
  } catch {
    fail(resourcePath, configurationPath, 'must be a valid locale tag')
  }
}

function validatePlaceholders(
  fallback: string,
  value: string,
  resourcePath: string,
  configurationPath: string,
): void {
  const fallbackPlaceholders = getPlaceholders(fallback)
  const valuePlaceholders = getPlaceholders(value)
  if (
    fallbackPlaceholders.length !== valuePlaceholders.length ||
    fallbackPlaceholders.some((placeholder, index) => placeholder !== valuePlaceholders[index])
  ) {
    fail(resourcePath, configurationPath, 'must use the same placeholders as the English message')
  }
}

function getPlaceholders(value: string): string[] {
  return [...value.matchAll(/\{([A-Za-z0-9_-]+)\}/g)]
    .map((match) => match[1] as string)
    .sort()
}

function assertAllowedKeys(
  value: Readonly<Record<string, unknown>>,
  allowedKeys: readonly string[],
  resourcePath: string,
  configurationPath: string,
): void {
  const allowed = new Set(allowedKeys)
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) fail(resourcePath, `${configurationPath}/${key}`, 'is not allowed')
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function fail(resourcePath: string, configurationPath: string, message: string): never {
  throw new RuntimeCatalogConfigurationError(resourcePath, configurationPath, message)
}
