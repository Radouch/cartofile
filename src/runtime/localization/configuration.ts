import type {
  LocalizedTextValueV2,
  MapLayerV2,
  ResolvedMapLayerV2,
} from '../types'
import { getLocaleCandidates, normalizeLocale } from './locale'

export function getInvalidLocalizedTextLocale(value: LocalizedTextValueV2): string | undefined {
  if (typeof value === 'string') return undefined

  for (const locale of Object.keys(value)) {
    try {
      normalizeLocale(locale)
    } catch {
      return locale
    }
  }

  return undefined
}

export function resolveLocalizedText(value: LocalizedTextValueV2, requestedLocale: string): string {
  if (typeof value === 'string') return value

  const localizedValues = new Map<string, string>()
  for (const [locale, text] of Object.entries(value)) {
    localizedValues.set(normalizeLocale(locale), text)
  }

  for (const locale of getLocaleCandidates(requestedLocale)) {
    const text = localizedValues.get(locale)
    if (text) return text
  }

  return value.en
}

export function resolveLocalizedLayers(
  layers: readonly MapLayerV2[],
  requestedLocale: string,
): readonly ResolvedMapLayerV2[] {
  return layers.map((layer) => {
    if (typeof layer.title === 'string') return layer as ResolvedMapLayerV2
    return {
      ...layer,
      title: resolveLocalizedText(layer.title, requestedLocale),
    }
  })
}
