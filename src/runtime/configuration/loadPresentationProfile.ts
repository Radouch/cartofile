import Ajv, { type ErrorObject } from 'ajv'

import type { PresentationProfileV3 } from '../types'
import { getInvalidLocalizedTextLocale } from '../localization/configuration'
import { isValidLocale } from '../localization/locale'
import { presentationProfileSchema } from './presentationProfileSchema'

const ajv = new Ajv({ allErrors: true, strict: true })
const validateProfile = ajv.compile<PresentationProfileV3>(presentationProfileSchema)

export class ProfileConfigurationError extends Error {
  constructor(
    readonly resourceUrl: string,
    readonly configurationPath: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(`${resourceUrl} ${configurationPath}: ${message}`, options)
    this.name = 'ProfileConfigurationError'
  }
}

export async function loadPresentationProfile(
  resource: string | URL,
  options: { baseUrl?: string | URL; signal?: AbortSignal } = {},
): Promise<PresentationProfileV3> {
  const resourceUrl = resolveResourceUrl(resource, options.baseUrl)
  let response: Response

  try {
    response = await fetch(resourceUrl, { signal: options.signal })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ProfileConfigurationError(resourceUrl, '/', 'could not be loaded', { cause: error })
  }

  if (!response.ok) {
    throw new ProfileConfigurationError(
      resourceUrl,
      '/',
      `could not be loaded (HTTP ${response.status})`,
    )
  }

  let profile: unknown
  try {
    profile = JSON.parse(await response.text())
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    if (options.signal?.aborted) throw error
    throw new ProfileConfigurationError(resourceUrl, '/', 'must contain valid JSON', { cause: error })
  }

  if (!validateProfile(profile)) {
    const validationError = getMostSpecificValidationError(validateProfile.errors)
    throw new ProfileConfigurationError(
      resourceUrl,
      getConfigurationPath(validationError),
      validationError?.message ?? 'does not match the presentation profile schema',
    )
  }

  validateProfileSemantics(profile, resourceUrl)

  return profile
}

function validateProfileSemantics(profile: PresentationProfileV3, resourceUrl: string): void {
  if (profile.locale !== undefined && !isValidLocale(profile.locale)) {
    throw new ProfileConfigurationError(resourceUrl, '/locale', 'must be a valid locale tag')
  }

  const swipe = profile.widgets?.swipe
  if (!swipe) return

  if (!swipe.enabled && swipe.initiallyActive) {
    throw new ProfileConfigurationError(
      resourceUrl,
      '/widgets/swipe/initiallyActive',
      'cannot be true when the swipe widget is disabled',
    )
  }

  for (const side of ['left', 'right'] as const) {
    const label = swipe[side]?.label
    if (label === undefined) continue
    const invalidLabelLocale = getInvalidLocalizedTextLocale(label)
    if (invalidLabelLocale) {
      throw new ProfileConfigurationError(
        resourceUrl,
        `/widgets/swipe/${side}/label/${invalidLabelLocale}`,
        'must be a valid locale tag',
      )
    }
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

function resolveResourceUrl(resource: string | URL, baseUrl?: string | URL): string {
  try {
    if (resource instanceof URL) return resource.href
    return new URL(resource, baseUrl ?? document.baseURI).href
  } catch (error) {
    throw new ProfileConfigurationError(String(resource), '/', 'must be a valid URL', { cause: error })
  }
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
