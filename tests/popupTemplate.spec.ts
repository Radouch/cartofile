import { describe, expect, it } from 'vitest'

import {
  compilePopupTemplateBundle,
  PopupTemplateConfigurationError,
} from '@/runtime/configuration/popupTemplate'

const definitions = [
  {
    id: 'details',
    title: { field: 'properties.title', format: 'localized' as const },
  },
]

describe('restricted popup template compiler', () => {
  it('compiles formatted elements, approved bindings, conditions, and repeats', () => {
    const templates = compilePopupTemplateBundle(
      `
        <template id="details">
          <h3 class="feature-title">{{ properties.title | localized }}</h3>
          <p><strong>{{ text("related") }}</strong></p>
          <ul v-if="exists(properties.links)">
            <li v-for="link in properties.links | localized">
              <a :href="link.url" target="_blank">{{ link.urlTitle }}</a>
            </li>
          </ul>
        </template>
      `,
      'https://example.test/popup-templates.html',
      definitions,
      [{ id: 'related', value: { en: 'Related links', cs: 'Související odkazy' } }],
    )

    expect(templates.get('details')).toMatchObject({
      id: 'details',
      nodes: [
        { type: 'element', tag: 'h3', className: 'feature-title' },
        { type: 'element', tag: 'p' },
        { type: 'element', tag: 'ul', condition: { path: 'properties.links' } },
      ],
    })
    expect(templates.get('details')?.nodes[2]).toMatchObject({
      type: 'element',
      children: [
        {
          type: 'element',
          tag: 'li',
          repeat: { item: 'link', path: 'properties.links', format: 'localized' },
        },
      ],
    })
  })

  it.each([
    ['arbitrary expressions', '<template id="details">{{ properties.title.toUpperCase() }}</template>'],
    ['event handlers', '<template id="details"><button @click="alert(1)">Open</button></template>'],
    ['raw HTML', '<template id="details"><div v-html="properties.description"></div></template>'],
    ['dynamic components', '<template id="details"><component :is="properties.tag" /></template>'],
    ['unsafe attributes', '<template id="details"><div :class="properties.class"></div></template>'],
  ])('rejects %s', (_description, source) => {
    expect(() => compilePopupTemplateBundle(source, 'https://example.test/templates.html', definitions)).toThrow(
      PopupTemplateConfigurationError,
    )
  })

  it('rejects missing and unreferenced template IDs', () => {
    expect(() =>
      compilePopupTemplateBundle(
        '<template id="other"><p>Other</p></template>',
        'https://example.test/templates.html',
        definitions,
      ),
    ).toThrow(/#details.*no matching template/)

    expect(() =>
      compilePopupTemplateBundle(
        '<template id="details"><p>Details</p></template><template id="other"><p>Other</p></template>',
        'https://example.test/templates.html',
        definitions,
      ),
    ).toThrow(/#other.*not referenced/)
  })
})
