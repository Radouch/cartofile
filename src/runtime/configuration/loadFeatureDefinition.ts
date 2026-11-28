import Ajv, { type ErrorObject } from 'ajv'

import { getInvalidLocalizedTextLocale } from '../localization/configuration'
import type {
  FeatureDefinitionV2,
  FeatureLayerV2,
  FeatureStyleRuleV1,
  LocalizedTextValueV2,
  ResolvedFeatureDefinitionV2,
} from '../types'
import {
  compilePopupTemplateBundle,
} from './popupTemplate'
import { featureDefinitionSchema } from './featureDefinitionSchema'

const ajv = new Ajv({ allErrors: true, strict: true })
const validateFeatureDefinition = ajv.compile<FeatureDefinitionV2>(featureDefinitionSchema)

export class FeatureDefinitionConfigurationError extends Error {
  constructor(
    readonly resourceUrl: string,
    readonly configurationPath: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(`${resourceUrl} ${configurationPath}: ${message}`, options)
    this.name = 'FeatureDefinitionConfigurationError'
  }
}

export async function loadFeatureDefinition(
  resource: string | URL,
  options: { baseUrl?: string | URL; signal?: AbortSignal } = {},
): Promise<ResolvedFeatureDefinitionV2> {
  const resourceUrl = resolveResourceUrl(resource, options.baseUrl)
  const { definition, resourceBaseUrl } = await loadDefinitionJson(resourceUrl, options.signal)

  if (!validateFeatureDefinition(definition)) {
    const validationError = getMostSpecificValidationError(validateFeatureDefinition.errors)
    throw new FeatureDefinitionConfigurationError(
      resourceUrl,
      getConfigurationPath(validationError),
      validationError?.message ?? 'does not match the feature definition schema',
    )
  }

  validateFeatureDefinitionSemantics(definition, resourceBaseUrl)
  const sources = definition.sources.map((source, sourceIndex) => ({
    ...source,
    data: resolveSafeResourceUrl(
      source.data,
      resourceBaseUrl,
      `/sources/${sourceIndex}/data`,
    ),
  }))
  const popupTemplateBundle = resolveSafeResourceUrl(
    definition.popupTemplateBundle,
    resourceBaseUrl,
    '/popupTemplateBundle',
  )
  const bundle = await loadTextResource(popupTemplateBundle, options.signal)
  const compiledTemplates = compilePopupTemplateBundle(
    bundle,
    popupTemplateBundle,
    definition.popupTemplates,
    definition.popupLabels,
  )
  const sourcesById = new Map(sources.map((source) => [source.id, source]))
  const layers = definition.layers.map((layer, layerIndex) => {
    const source = sourcesById.get(layer.source)
    const popup = compiledTemplates.get(layer.popupTemplate)
    if (!source || !popup) {
      throw new FeatureDefinitionConfigurationError(
        resourceBaseUrl,
        `/layers/${layerIndex}`,
        'references a resource that was not resolved',
      )
    }
    const { popupTemplate: _popupTemplate, ...layerWithoutTemplate } = layer
    return {
      ...layerWithoutTemplate,
      source,
      title: layer.title,
      styles: layer.styles.map((rule, ruleIndex) =>
        resolveStyleRule(rule, resourceBaseUrl, layerIndex, ruleIndex),
      ),
      popup,
    }
  })

  return {
    definition: {
      ...definition,
      popupTemplateBundle,
      sources,
      layers: definition.layers.map((layer, layerIndex) => ({
        ...layer,
        styles: layers[layerIndex]?.styles ?? layer.styles,
      })),
    },
    layers: layers.map((layer) => ({
      ...layer,
      title: resolveLocalizedText(layer.title, 'en'),
      localizedTitle: layer.title,
      legend: layer.legend.map((entry) => ({
        id: entry.id,
        ruleId: entry.ruleId,
        label: resolveLocalizedText(entry.label, 'en'),
        localizedLabel: entry.label,
        ...(entry.description
          ? {
              description: resolveLocalizedText(entry.description, 'en'),
              localizedDescription: entry.description,
            }
          : {}),
      })),
    })),
  }
}

export function resolveFeatureDefinitionLocale(
  definition: ResolvedFeatureDefinitionV2,
  requestedLocale: string,
): ResolvedFeatureDefinitionV2 {
  return {
    definition: definition.definition,
    layers: definition.layers.map((layer) => ({
      ...layer,
      title: resolveLocalizedText(layer.localizedTitle, requestedLocale),
      legend: layer.legend.map((entry) => ({
        ...entry,
        label: resolveLocalizedText(entry.localizedLabel, requestedLocale),
        ...(entry.localizedDescription
          ? { description: resolveLocalizedText(entry.localizedDescription, requestedLocale) }
          : {}),
      })),
    })),
  }
}

export function validateFeatureDefinitionSemantics(
  definition: FeatureDefinitionV2,
  resourceUrl: string,
): void {
  const sourceIds = new Set<string>()
  definition.sources.forEach((source, sourceIndex) => {
    if (sourceIds.has(source.id)) {
      throw new FeatureDefinitionConfigurationError(
        resourceUrl,
        `/sources/${sourceIndex}/id`,
        'must be unique',
      )
    }
    sourceIds.add(source.id)
    assertSafeResourceUrl(source.data, resourceUrl, `/sources/${sourceIndex}/data`)
  })

  assertSafeResourceUrl(definition.popupTemplateBundle, resourceUrl, '/popupTemplateBundle')

  const templateIds = new Set<string>()
  definition.popupTemplates.forEach((template, templateIndex) => {
    if (templateIds.has(template.id)) {
      throw new FeatureDefinitionConfigurationError(
        resourceUrl,
        `/popupTemplates/${templateIndex}/id`,
        'must be unique',
      )
    }
    templateIds.add(template.id)
    if (!template.title.field.startsWith('properties.')) {
      throw new FeatureDefinitionConfigurationError(
        resourceUrl,
        `/popupTemplates/${templateIndex}/title/field`,
        'must start with "properties."',
      )
    }
  })

  const labelIds = new Set<string>()
  definition.popupLabels?.forEach((label, labelIndex) => {
    if (labelIds.has(label.id)) {
      throw new FeatureDefinitionConfigurationError(
        resourceUrl,
        `/popupLabels/${labelIndex}/id`,
        'must be unique',
      )
    }
    labelIds.add(label.id)
    validateLocalizedText(label.value, resourceUrl, `/popupLabels/${labelIndex}/value`)
  })

  const layerIds = new Set<string>()
  definition.layers.forEach((layer, layerIndex) => {
    const path = `/layers/${layerIndex}`
    if (layerIds.has(layer.id)) {
      throw new FeatureDefinitionConfigurationError(resourceUrl, `${path}/id`, 'must be unique')
    }
    layerIds.add(layer.id)

    if (!sourceIds.has(layer.source)) {
      throw new FeatureDefinitionConfigurationError(
        resourceUrl,
        `${path}/source`,
        `references unknown feature source "${layer.source}"`,
      )
    }
    if (!templateIds.has(layer.popupTemplate)) {
      throw new FeatureDefinitionConfigurationError(
        resourceUrl,
        `${path}/popupTemplate`,
        `references unknown popup template "${layer.popupTemplate}"`,
      )
    }

    validateLocalizedText(layer.title, resourceUrl, `${path}/title`)
    validateStyleRules(layer, resourceUrl, layerIndex)
    validateLegend(layer, resourceUrl, layerIndex)
  })
}

function validateStyleRules(layer: FeatureLayerV2, resourceUrl: string, layerIndex: number): void {
  const ruleIds = new Set<string>()
  layer.styles.forEach((rule, ruleIndex) => {
    const path = `/layers/${layerIndex}/styles/${ruleIndex}`
    if (ruleIds.has(rule.id)) {
      throw new FeatureDefinitionConfigurationError(resourceUrl, `${path}/id`, 'must be unique')
    }
    ruleIds.add(rule.id)
    if (rule.match && rule.match.values.length === 0) {
      throw new FeatureDefinitionConfigurationError(
        resourceUrl,
        `${path}/match/values`,
        'must contain at least one value',
      )
    }
    if (rule.style.type === 'icon') {
      assertSafeResourceUrl(rule.style.image, resourceUrl, `${path}/style/image`)
    }
  })
}

function validateLegend(layer: FeatureLayerV2, resourceUrl: string, layerIndex: number): void {
  const ruleIds = new Set(layer.styles.map((rule) => rule.id))
  const legendIds = new Set<string>()
  layer.legend.forEach((entry, entryIndex) => {
    const path = `/layers/${layerIndex}/legend/${entryIndex}`
    if (legendIds.has(entry.id)) {
      throw new FeatureDefinitionConfigurationError(resourceUrl, `${path}/id`, 'must be unique')
    }
    legendIds.add(entry.id)
    if (!ruleIds.has(entry.ruleId)) {
      throw new FeatureDefinitionConfigurationError(
        resourceUrl,
        `${path}/ruleId`,
        `references unknown style rule "${entry.ruleId}"`,
      )
    }
    validateLocalizedText(entry.label, resourceUrl, `${path}/label`)
    if (entry.description) validateLocalizedText(entry.description, resourceUrl, `${path}/description`)
  })
}

function resolveStyleRule(
  rule: FeatureStyleRuleV1,
  resourceUrl: string,
  layerIndex: number,
  ruleIndex: number,
): FeatureStyleRuleV1 {
  if (rule.style.type !== 'icon') return rule
  return {
    ...rule,
    style: {
      ...rule.style,
      image: resolveSafeResourceUrl(
        rule.style.image,
        resourceUrl,
        `/layers/${layerIndex}/styles/${ruleIndex}/style/image`,
      ),
    },
  }
}

function validateLocalizedText(
  value: LocalizedTextValueV2,
  resourceUrl: string,
  configurationPath: string,
): void {
  const invalidLocale = getInvalidLocalizedTextLocale(value)
  if (invalidLocale) {
    throw new FeatureDefinitionConfigurationError(
      resourceUrl,
      `${configurationPath}/${invalidLocale}`,
      'must be a valid locale tag',
    )
  }
}

function resolveLocalizedText(value: LocalizedTextValueV2, requestedLocale: string): string {
  if (typeof value === 'string') return value
  const candidates = [requestedLocale, requestedLocale.split('-')[0], 'en']
  for (const candidate of candidates) {
    if (value[candidate]) return value[candidate]
  }
  return value.en
}

async function loadDefinitionJson(
  resourceUrl: string,
  signal?: AbortSignal,
): Promise<{ definition: unknown; resourceBaseUrl: string }> {
  let response: Response
  try {
    response = await fetch(resourceUrl, { signal })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new FeatureDefinitionConfigurationError(resourceUrl, '/', 'could not be loaded', {
      cause: error,
    })
  }
  if (!response.ok) {
    throw new FeatureDefinitionConfigurationError(
      resourceUrl,
      '/',
      `could not be loaded (HTTP ${response.status})`,
    )
  }

  let definition: unknown
  try {
    definition = JSON.parse(await response.text())
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    if (signal?.aborted) throw error
    throw new FeatureDefinitionConfigurationError(resourceUrl, '/', 'must contain valid JSON', {
      cause: error,
    })
  }
  return { definition, resourceBaseUrl: response.url || resourceUrl }
}

async function loadTextResource(resourceUrl: string, signal?: AbortSignal): Promise<string> {
  let response: Response
  try {
    response = await fetch(resourceUrl, { signal })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new FeatureDefinitionConfigurationError(resourceUrl, '/', 'could not be loaded', {
      cause: error,
    })
  }
  if (!response.ok) {
    throw new FeatureDefinitionConfigurationError(
      resourceUrl,
      '/',
      `could not be loaded (HTTP ${response.status})`,
    )
  }
  try {
    return await response.text()
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    if (signal?.aborted) throw error
    throw new FeatureDefinitionConfigurationError(resourceUrl, '/', 'could not be read', {
      cause: error,
    })
  }
}

function assertSafeResourceUrl(value: string, resourceUrl: string, path: string): void {
  resolveSafeResourceUrl(value, resourceUrl, path)
}

function resolveSafeResourceUrl(value: string, resourceUrl: string, path: string): string {
  let resolved: URL
  try {
    resolved = new URL(value, resourceUrl)
  } catch (error) {
    throw new FeatureDefinitionConfigurationError(resourceUrl, path, 'must be a valid URL', {
      cause: error,
    })
  }
  if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
    throw new FeatureDefinitionConfigurationError(
      resourceUrl,
      path,
      'must use an http or https URL',
    )
  }
  return resolved.href
}

function resolveResourceUrl(resource: string | URL, baseUrl?: string | URL): string {
  try {
    if (resource instanceof URL) return resource.href
    return new URL(resource, baseUrl ?? document.baseURI).href
  } catch (error) {
    throw new FeatureDefinitionConfigurationError(String(resource), '/', 'must be a valid URL', {
      cause: error,
    })
  }
}

function getMostSpecificValidationError(
  errors: readonly ErrorObject[] | null | undefined,
): ErrorObject | undefined {
  return errors?.reduce<ErrorObject | undefined>((mostSpecific, error) => {
    if (!mostSpecific) return error
    const errorDepth = error.instancePath.split('/').length
    const currentDepth = mostSpecific.instancePath.split('/').length
    if (errorDepth !== currentDepth) return errorDepth > currentDepth ? error : mostSpecific

    const branchError = ['additionalProperties', 'required', 'oneOf'].includes(error.keyword)
    const currentBranchError = ['additionalProperties', 'required', 'oneOf'].includes(
      mostSpecific.keyword,
    )
    return currentBranchError && !branchError ? error : mostSpecific
  }, undefined)
}

function getConfigurationPath(error: ErrorObject | undefined): string {
  if (!error) return '/'
  if (error.keyword === 'required') {
    return `${error.instancePath}/${String(error.params.missingProperty)}` || '/'
  }
  if (error.keyword === 'additionalProperties') {
    return `${error.instancePath}/${String(error.params.additionalProperty)}` || '/'
  }
  return error.instancePath || '/'
}
