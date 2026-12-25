// @vitest-environment node

import { readFile, readdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import Ajv from 'ajv'
import { describe, expect, it } from 'vitest'

import { featureDefinitionSchema } from '@/runtime/configuration/featureDefinitionSchema'
import { compilePopupTemplateBundle } from '@/runtime/configuration/popupTemplate'
import { validateMapDefinitionSemantics } from '@/runtime/configuration/loadMapDefinition'
import { mapDefinitionSchema } from '@/runtime/configuration/mapDefinitionSchema'
import { presentationProfileSchema } from '@/runtime/configuration/presentationProfileSchema'
import { resolveMapComposition } from '@/runtime/configuration/resolveMapState'
import type {
  FeatureDefinitionV2,
  MapDefinitionV2,
  PresentationProfileV3,
  ResolvedFeatureDefinitionV2,
} from '@/runtime/types'

const profileSchemaPath = fileURLToPath(
  new URL('../public/schemas/presentation-profile.v3.schema.json', import.meta.url),
)
const mapSchemaPath = fileURLToPath(
  new URL('../public/schemas/map-definition.v2.schema.json', import.meta.url),
)
const featureSchemaPath = fileURLToPath(
  new URL('../public/schemas/feature-definition.v2.schema.json', import.meta.url),
)
const profilesDirectory = fileURLToPath(new URL('../public/config/profiles/', import.meta.url))
const mapsDirectory = fileURLToPath(new URL('../public/config/maps/', import.meta.url))
const featureDefinitionPath = fileURLToPath(
  new URL('../public/config/features/feature-definition.json', import.meta.url),
)
const popupTemplateBundlePath = fileURLToPath(
  new URL('../public/config/features/popup-templates.html', import.meta.url),
)

describe('checked-in v2 configuration', () => {
  it('publishes the same schemas used by the runtime', async () => {
    const [publishedProfileSchema, publishedMapSchema, publishedFeatureSchema] = await Promise.all([
      readJson(profileSchemaPath),
      readJson(mapSchemaPath),
      readJson(featureSchemaPath),
    ])

    expect(publishedProfileSchema).toEqual(presentationProfileSchema)
    expect(publishedMapSchema).toEqual(mapDefinitionSchema)
    expect(publishedFeatureSchema).toEqual(featureDefinitionSchema)
  })

  it('keeps the files of the example out of the application assets', async () => {
    // Vite copies public/ next to the built application, whose own files go to assets/.
    const published = await readdir(fileURLToPath(new URL('../public/', import.meta.url)), { recursive: true })
    expect(published.filter((file) => /^assets[\\/].*\./.test(file))).toEqual([])
    const definition = await readJson(featureDefinitionPath) as FeatureDefinitionV2
    const images = definition.layers.flatMap(({ styles }) => styles)
      .flatMap(({ style }) => style.type === 'icon' ? [style.image] : [])
    expect(images.length).toBeGreaterThan(0)
    for (const image of images) {
      const file = new URL(image, new URL('../public/config/features/feature-definition.json', import.meta.url))
      expect(await readFile(fileURLToPath(file), 'utf8')).toContain('<svg')
    }
  })

  it('validates every checked-in profile', async () => {
    const validate = new Ajv({ allErrors: true, strict: true }).compile(presentationProfileSchema)
    const profileFiles = (await readdir(profilesDirectory)).filter((file) => file.endsWith('.json'))

    expect(profileFiles.length).toBeGreaterThan(0)
    for (const profileFile of profileFiles) {
      const profile = await readJson(`${profilesDirectory}/${profileFile}`)
      expect(validate(profile), `${profileFile}: ${JSON.stringify(validate.errors)}`).toBe(true)
    }
  })

  it('validates every checked-in map definition', async () => {
    const validate = new Ajv({ allErrors: true, strict: true }).compile(mapDefinitionSchema)
    const mapFiles = (await readdir(mapsDirectory)).filter((file) => file.endsWith('.json'))

    expect(mapFiles.length).toBeGreaterThan(0)
    for (const mapFile of mapFiles) {
      const definition = (await readJson(`${mapsDirectory}/${mapFile}`)) as MapDefinitionV2
      expect(validate(definition), `${mapFile}: ${JSON.stringify(validate.errors)}`).toBe(true)
      expect(() => validateMapDefinitionSemantics(definition, mapFile)).not.toThrow()
    }
  })

  it('validates the checked-in feature definition and popup bundle', async () => {
    const validate = new Ajv({ allErrors: true, strict: true }).compile(featureDefinitionSchema)
    const definition = (await readJson(featureDefinitionPath)) as FeatureDefinitionV2
    expect(validate(definition), JSON.stringify(validate.errors)).toBe(true)

    const bundle = await readFile(popupTemplateBundlePath, 'utf8')
    const templates = compilePopupTemplateBundle(
      bundle,
      popupTemplateBundlePath,
      definition.popupTemplates,
      definition.popupLabels,
    )
    expect(templates.size).toBe(definition.popupTemplates.length)
  })

  it('resolves every checked-in profile against the checked-in map', async () => {
    const definition = (await readJson(`${mapsDirectory}/map-definition.json`)) as MapDefinitionV2
    const featureDefinition = await toResolvedFeatureDefinition(
      (await readJson(featureDefinitionPath)) as FeatureDefinitionV2,
    )
    const profileFiles = (await readdir(profilesDirectory)).filter((file) => file.endsWith('.json'))

    for (const profileFile of profileFiles) {
      const profile = (await readJson(`${profilesDirectory}/${profileFile}`)) as PresentationProfileV3
      expect(() => resolveMapComposition(definition, profile, profileFile, 'en', featureDefinition)).not.toThrow()
    }
  })

  it('compares the same world features over different base maps in the standalone demo', async () => {
    const definition = (await readJson(`${mapsDirectory}/map-definition.json`)) as MapDefinitionV2
    const featureDefinition = await toResolvedFeatureDefinition(
      (await readJson(featureDefinitionPath)) as FeatureDefinitionV2,
    )
    const profile = (await readJson(`${profilesDirectory}/single-standalone.json`)) as PresentationProfileV3
    const { swipe } = resolveMapComposition(definition, profile, 'single-standalone.json', 'en', featureDefinition)
    expect(swipe?.left.base.id).toBe('osm-muted')
    expect(swipe?.right.base.id).toBe('nasa-blue-marble')
    expect(swipe?.right.features.map(({ id }) => id)).toEqual(swipe?.left.features.map(({ id }) => id))
    expect(swipe?.right.features).toHaveLength(3)
  })

  it('rejects outdated profile and feature schema versions', () => {
    const validateFeature = new Ajv({ allErrors: true, strict: true }).compile(featureDefinitionSchema)
    const validateProfile = new Ajv({ allErrors: true, strict: true }).compile(presentationProfileSchema)

    expect(validateFeature({ schemaVersion: 1 })).toBe(false)
    expect(validateFeature({ schemaVersion: 2 })).toBe(false)
    expect(validateProfile({ schemaVersion: 2 })).toBe(false)
  })
})

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8'))
}

async function toResolvedFeatureDefinition(definition: FeatureDefinitionV2): Promise<ResolvedFeatureDefinitionV2> {
  const sourcesById = new Map(definition.sources.map((source) => [source.id, source]))
  const bundle = await readFile(popupTemplateBundlePath, 'utf8')
  const templates = compilePopupTemplateBundle(
    bundle,
    popupTemplateBundlePath,
    definition.popupTemplates,
    definition.popupLabels,
  )
  return {
    definition,
    layers: definition.layers.map((layer) => ({
      id: layer.id,
      title: localizedText(layer.title),
      localizedTitle: layer.title,
      source: sourcesById.get(layer.source)!,
      styles: layer.styles,
      popup: templates.get(layer.popupTemplate)!,
      legend: layer.legend.map((entry) => {
        const { description, ...entryWithoutDescription } = entry
        return {
          ...entryWithoutDescription,
          label: localizedText(entry.label),
          localizedLabel: entry.label,
          ...(description
            ? { description: localizedText(description), localizedDescription: description }
            : {}),
        }
      }),
    })),
  }
}

function localizedText(value: string | { readonly en: string }): string {
  return typeof value === 'string' ? value : value.en
}
