import Ajv, { type ErrorObject } from 'ajv'

import type { MapDefinitionV2 } from '../types'
import { getInvalidLocalizedTextLocale } from '../localization/configuration'
import { mapDefinitionSchema } from './mapDefinitionSchema'

const ajv = new Ajv({ allErrors: true, strict: true })
const validateMapDefinition = ajv.compile<MapDefinitionV2>(mapDefinitionSchema)

export class MapDefinitionConfigurationError extends Error {
  constructor(
    readonly resourceUrl: string,
    readonly configurationPath: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(`${resourceUrl} ${configurationPath}: ${message}`, options)
    this.name = 'MapDefinitionConfigurationError'
  }
}

export async function loadMapDefinition(
  resource: string | URL,
  options: { baseUrl?: string | URL; signal?: AbortSignal } = {},
): Promise<MapDefinitionV2> {
  const resourceUrl = resolveResourceUrl(resource, options.baseUrl)
  let response: Response

  try {
    response = await fetch(resourceUrl, { signal: options.signal })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new MapDefinitionConfigurationError(resourceUrl, '/', 'could not be loaded', { cause: error })
  }

  if (!response.ok) {
    throw new MapDefinitionConfigurationError(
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
    if (options.signal?.aborted) throw error
    throw new MapDefinitionConfigurationError(resourceUrl, '/', 'must contain valid JSON', {
      cause: error,
    })
  }

  if (!validateMapDefinition(definition)) {
    const validationError = getMostSpecificValidationError(validateMapDefinition.errors)
    throw new MapDefinitionConfigurationError(
      resourceUrl,
      getConfigurationPath(validationError),
      validationError?.message ?? 'does not match the map definition schema',
    )
  }

  validateMapDefinitionSemantics(definition, resourceUrl)
  const resourceBaseUrl = response.url || resourceUrl
  return {
    ...definition,
    layers: definition.layers.map((layer, layerIndex) => ({
      ...layer,
      tiles: layer.tiles.map((tile, tileIndex) =>
        resolveTileUrl(tile, resourceBaseUrl, `/layers/${layerIndex}/tiles/${tileIndex}`),
      ),
    })),
  }
}

export function validateMapDefinitionSemantics(
  definition: MapDefinitionV2,
  resourceUrl: string,
): void {
  const layerIds = new Set<string>()
  let hasBaseLayer = false

  definition.layers.forEach((layer, layerIndex) => {
    const path = `/layers/${layerIndex}`
    if (layerIds.has(layer.id)) {
      throw new MapDefinitionConfigurationError(resourceUrl, `${path}/id`, 'must be unique')
    }
    layerIds.add(layer.id)
    hasBaseLayer ||= layer.role === 'base'

    const invalidTitleLocale = getInvalidLocalizedTextLocale(layer.title)
    if (invalidTitleLocale) {
      throw new MapDefinitionConfigurationError(
        resourceUrl,
        `${path}/title/${invalidTitleLocale}`,
        'must be a valid locale tag',
      )
    }

    if (
      layer.minZoom !== undefined &&
      layer.maxZoom !== undefined &&
      layer.minZoom > layer.maxZoom
    ) {
      throw new MapDefinitionConfigurationError(
        resourceUrl,
        `${path}/minZoom`,
        'must not exceed maxZoom',
      )
    }

    if (layer.bounds && (layer.bounds[0] >= layer.bounds[2] || layer.bounds[1] >= layer.bounds[3])) {
      throw new MapDefinitionConfigurationError(
        resourceUrl,
        `${path}/bounds`,
        'must contain west/south values below east/north values',
      )
    }

    layer.tiles.forEach((tile, tileIndex) => {
      const requiredPlaceholders =
        layer.type === 'raster-wms' ? ['{bbox-epsg-3857}'] : ['{z}', '{x}', '{y}']
      const missingPlaceholder = requiredPlaceholders.find((placeholder) => !tile.includes(placeholder))

      if (missingPlaceholder) {
        throw new MapDefinitionConfigurationError(
          resourceUrl,
          `${path}/tiles/${tileIndex}`,
          layer.type === 'raster-wms'
            ? `must contain the ${missingPlaceholder} placeholder`
            : 'must contain {z}, {x}, and {y} placeholders',
        )
      }
    })
  })

  if (!hasBaseLayer) {
    throw new MapDefinitionConfigurationError(resourceUrl, '/layers', 'must contain a base layer')
  }

  if (definition.defaultBase !== undefined) {
    const defaultBase = definition.layers.find((layer) => layer.id === definition.defaultBase)
    if (!defaultBase) {
      throw new MapDefinitionConfigurationError(
        resourceUrl,
        '/defaultBase',
        `references unknown map layer "${definition.defaultBase}"`,
      )
    }
    if (defaultBase.role !== 'base') {
      throw new MapDefinitionConfigurationError(
        resourceUrl,
        '/defaultBase',
        'must reference a base layer',
      )
    }
  }
}

function resolveResourceUrl(resource: string | URL, baseUrl?: string | URL): string {
  try {
    if (resource instanceof URL) return resource.href
    return new URL(resource, baseUrl ?? document.baseURI).href
  } catch (error) {
    throw new MapDefinitionConfigurationError(String(resource), '/', 'must be a valid URL', {
      cause: error,
    })
  }
}

function resolveTileUrl(tile: string, resourceUrl: string, path: string): string {
  try {
    return new URL(tile, resourceUrl).href
      .replaceAll('%7Bz%7D', '{z}')
      .replaceAll('%7Bx%7D', '{x}')
      .replaceAll('%7By%7D', '{y}')
      .replaceAll('%7Bbbox-epsg-3857%7D', '{bbox-epsg-3857}')
  } catch (error) {
    throw new MapDefinitionConfigurationError(resourceUrl, path, 'must be a valid URL', {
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
