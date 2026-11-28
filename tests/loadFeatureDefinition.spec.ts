import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  FeatureDefinitionConfigurationError,
  loadFeatureDefinition,
} from '@/runtime/configuration/loadFeatureDefinition'
import { PopupTemplateConfigurationError } from '@/runtime/configuration/popupTemplate'

const validDefinition = {
  schemaVersion: 2,
  id: 'themes',
  sources: [
    {
      id: 'sample',
      type: 'geojson',
      data: './data/sample.geojson',
      attribution: 'Example provider',
    },
  ],
  popupTemplateBundle: './popup-templates.html',
  popupTemplates: [
    {
      id: 'details',
      title: { field: 'properties.title', format: 'localized' },
    },
  ],
  popupLabels: [{ id: 'related-link', value: { en: 'Related link' } }],
  layers: [
    {
      id: 'places',
      title: { en: 'Places', cs: 'Místa' },
      source: 'sample',
      popupTemplate: 'details',
      styles: [
        {
          id: 'place',
          geometry: 'Point',
          style: {
            type: 'icon',
            image: '../assets/place.svg',
            fallback: { type: 'circle', color: '#d24b32', radius: 8 },
          },
        },
      ],
      legend: [{ id: 'place-entry', label: 'Place', ruleId: 'place' }],
    },
  ],
}

const templateBundle = `
<template id="details">
  <h3 class="feature-title">{{ properties.title | localized }}</h3>
  <a v-if="exists(properties.url)" :href="properties.url" target="_blank">{{ text("related-link") }}</a>
</template>
`

const fetchMock = vi.fn()

describe('loadFeatureDefinition', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('resolves the GeoJSON, icon, and popup bundle URLs against the final definition URL', async () => {
    fetchMock
      .mockResolvedValueOnce(response(JSON.stringify(validDefinition)))
      .mockResolvedValueOnce(response(templateBundle))

    const definition = await loadFeatureDefinition('./features.json', {
      baseUrl: 'https://example.test/config/index.html',
    })

    expect(fetchMock).toHaveBeenNthCalledWith(1, 'https://example.test/config/features.json', {
      signal: undefined,
    })
    expect(fetchMock).toHaveBeenNthCalledWith(2, 'https://example.test/config/popup-templates.html', {
      signal: undefined,
    })
    expect(definition.layers[0]?.source.data).toBe(
      'https://example.test/config/data/sample.geojson',
    )
    expect(definition.layers[0]?.styles[0]?.style).toMatchObject({
      type: 'icon',
      image: 'https://example.test/assets/place.svg',
    })
    expect(definition.layers[0]?.popup.id).toBe('details')
    expect(definition.layers[0]?.title).toBe('Places')
    expect(definition.layers[0]?.legend[0]?.label).toBe('Place')
  })

  it('uses the response URL when the definition resource redirects', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ...response(JSON.stringify(validDefinition)),
        url: 'https://cdn.example.test/v3/features.json',
      })
      .mockResolvedValueOnce(response(templateBundle))

    const definition = await loadFeatureDefinition('https://example.test/features.json')

    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'https://cdn.example.test/v3/popup-templates.html',
      { signal: undefined },
    )
    expect(definition.layers[0]?.source.data).toBe(
      'https://cdn.example.test/v3/data/sample.geojson',
    )
  })

  it('rejects unsafe icon resources with their configuration path', async () => {
    fetchMock.mockResolvedValueOnce(
      response(
        JSON.stringify({
          ...validDefinition,
          layers: [
            {
              ...validDefinition.layers[0],
              styles: [
                {
                  ...validDefinition.layers[0].styles[0],
                  style: {
                    ...validDefinition.layers[0].styles[0].style,
                    image: 'javascript:alert(1)',
                  },
                },
              ],
            },
          ],
        }),
      ),
    )

    await expect(loadFeatureDefinition('/unsafe.json')).rejects.toMatchObject({
      configurationPath: '/layers/0/styles/0/style/image',
    } satisfies Partial<FeatureDefinitionConfigurationError>)
  })

  it('rejects malformed popup bundles with template diagnostics', async () => {
    fetchMock
      .mockResolvedValueOnce(response(JSON.stringify(validDefinition)))
      .mockResolvedValueOnce(response('<template id="details"><v-html="properties.html" /></template>'))

    await expect(loadFeatureDefinition('/malformed.json')).rejects.toBeInstanceOf(
      PopupTemplateConfigurationError,
    )
  })

  it('rejects unknown popup template references before loading the bundle', async () => {
    fetchMock.mockResolvedValueOnce(
      response(
        JSON.stringify({
          ...validDefinition,
          layers: [{ ...validDefinition.layers[0], popupTemplate: 'missing' }],
        }),
      ),
    )

    await expect(loadFeatureDefinition('/unknown-template.json')).rejects.toMatchObject({
      configurationPath: '/layers/0/popupTemplate',
    } satisfies Partial<FeatureDefinitionConfigurationError>)
    expect(fetchMock).toHaveBeenCalledOnce()
  })
})

function response(body: string): Response {
  return {
    ok: true,
    status: 200,
    url: '',
    text: async () => body,
  } as Response
}
