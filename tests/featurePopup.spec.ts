import { describe, expect, it } from 'vitest'

import { renderFeaturePopup } from '@/runtime/featurePopup'
import type {
  CompiledPopupTemplateV2,
  FeatureSelectionV1,
  ResolvedFeatureLayerV2,
} from '@/runtime/types'

const popup: CompiledPopupTemplateV2 = {
  id: 'details',
  title: { field: 'properties.title', format: 'localized' },
  labels: {
    'related-link': { en: 'Related link', cs: 'Související odkaz' },
  },
  nodes: [
    {
      type: 'element',
      tag: 'h3',
      className: 'feature-title',
      children: [
        {
          type: 'text',
          parts: [{ kind: 'path', path: 'properties.title', format: 'localized' }],
        },
      ],
    },
    {
      type: 'element',
      tag: 'div',
      className: 'feature-description',
      children: [
        {
          type: 'text',
          parts: [{ kind: 'path', path: 'properties.description', format: 'localized' }],
        },
      ],
    },
    {
      type: 'element',
      tag: 'a',
      className: 'feature-link',
      href: { kind: 'path', path: 'link.url' },
      targetBlank: true,
      repeat: { item: 'link', path: 'properties.links', format: 'localized' },
      children: [
        {
          type: 'text',
          parts: [{ kind: 'label', id: 'related-link' }],
        },
      ],
    },
  ],
}

const layer: ResolvedFeatureLayerV2 = {
  id: 'places',
  title: 'Places',
  localizedTitle: { en: 'Places', cs: 'Místa' },
  source: {
    id: 'sample',
    type: 'geojson',
    data: 'https://example.test/config/data/sample.geojson',
    attribution: 'Example',
  },
  styles: [
    {
      id: 'place',
      geometry: 'Point',
      style: { type: 'circle', color: '#d24b32', radius: 8 },
    },
  ],
  legend: [
    { id: 'place-entry', ruleId: 'place', label: 'Place', localizedLabel: { en: 'Place' } },
  ],
  popup,
}

const selection: FeatureSelectionV1 = {
  layerId: 'places',
  featureId: 'place-1',
  properties: {
    title: { en: 'English title', cs: 'Český název' },
    description: { en: 'English description', cs: 'Český popis' },
    links: {
      cs: [
        { url: 'https://example.test/reference', urlTitle: 'Reference' },
        { url: 'javascript:alert(1)', urlTitle: 'Unsafe' },
      ],
    },
  },
  geometry: { type: 'Point', coordinates: [14, 50] },
  anchor: [14, 50],
}

describe('safe feature popup template rendering', () => {
  it('renders localized text, classed elements, repeated links, and safe URLs', () => {
    expect(renderFeaturePopup(layer, selection, 'cs')).toEqual({
      title: 'Český název',
      nodes: [
        {
          type: 'element',
          tag: 'h3',
          className: 'feature-title',
          children: [{ type: 'text', text: 'Český název' }],
        },
        {
          type: 'element',
          tag: 'div',
          className: 'feature-description',
          children: [{ type: 'text', text: 'Český popis' }],
        },
        {
          type: 'link',
          href: 'https://example.test/reference',
          className: 'feature-link',
          children: [{ type: 'text', text: 'Související odkaz' }],
        },
      ],
    })
  })

  it('renders every item of a long list', () => {
    const links = Array.from({ length: 150 }, (_, index) => ({ url: `https://example.test/${index}` }))
    const long = { ...selection, properties: { ...selection.properties, links: { cs: links } } }
    const rendered = renderFeaturePopup(layer, long, 'cs').nodes.filter((node) => node.type === 'link')
    expect(rendered).toHaveLength(150)
    expect(rendered.at(-1)).toMatchObject({ href: 'https://example.test/149' })
  })

  it('omits nodes with missing values', () => {
    const withoutOptionalContent = {
      ...selection,
      properties: {
        title: 'Title',
        description: 'Description',
        links: { en: [] },
      },
    }

    expect(renderFeaturePopup(layer, withoutOptionalContent, 'en')).toEqual({
      title: 'Title',
      nodes: [
        {
          type: 'element',
          tag: 'h3',
          className: 'feature-title',
          children: [{ type: 'text', text: 'Title' }],
        },
        {
          type: 'element',
          tag: 'div',
          className: 'feature-description',
          children: [{ type: 'text', text: 'Description' }],
        },
      ],
    })
  })
})
