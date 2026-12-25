const layerIdSchema = {
  type: 'string',
  pattern: '^[a-z][a-z0-9-]*$',
} as const

const localizedTextSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['en'],
  properties: {
    en: {
      type: 'string',
      minLength: 1,
    },
  },
  patternProperties: {
    '^(?!en$)[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$': {
      type: 'string',
      minLength: 1,
    },
  },
} as const

const localizedTextValueSchema = {
  oneOf: [
    {
      type: 'string',
      minLength: 1,
    },
    {
      $ref: '#/definitions/localizedText',
    },
  ],
} as const

const layerChoices = { type: 'array', uniqueItems: true, items: layerIdSchema } as const

const swipeWidgetSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['enabled'],
  properties: {
    enabled: {
      type: 'boolean',
    },
    initiallyActive: {
      type: 'boolean',
    },
    initialPosition: {
      type: 'number',
      minimum: 0,
      maximum: 100,
    },
    selectableLayers: {
      type: 'object',
      additionalProperties: false,
      properties: { basemaps: layerChoices, overlays: layerChoices, featureLayers: layerChoices },
    },
    allowLayerSelection: {
      type: 'boolean',
    },
    left: {
      type: 'object',
      additionalProperties: false,
      properties: {
        label: {
          ...localizedTextValueSchema,
        },
      },
    },
    right: {
      type: 'object',
      additionalProperties: false,
      properties: {
        label: {
          ...localizedTextValueSchema,
        },
        base: layerIdSchema,
        overlays: {
          type: 'array',
          items: layerIdSchema,
          uniqueItems: true,
        },
        featureLayers: {
          type: 'array',
          items: layerIdSchema,
          uniqueItems: true,
        },
      },
    },
  },
} as const

export const presentationProfileSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  $id: 'presentation-profile.v3.schema.json',
  title: 'CartoFile presentation profile v3',
  definitions: {
    localizedText: localizedTextSchema,
  },
  type: 'object',
  additionalProperties: false,
  required: [
    'schemaVersion',
    'id',
    'interactionMode',
    'projectionSwitcher',
    'initialView',
    'initialMapState',
  ],
  properties: {
    $schema: {
      type: 'string',
      minLength: 1,
    },
    schemaVersion: {
      const: 3,
    },
    id: {
      type: 'string',
      pattern: '^[a-z][a-z0-9-]*$',
    },
    locale: {
      type: 'string',
      minLength: 1,
      pattern: '^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$',
    },
    interactionMode: {
      enum: ['direct', 'cooperative'],
    },
    clickTolerance: {
      type: 'integer',
      minimum: 0,
      maximum: 40,
    },
    compactBreakpoint: { type: 'integer', minimum: 1 },
    initialFeature: {
      type: 'object',
      additionalProperties: false,
      required: ['layerId', 'id'],
      properties: {
        layerId: { type: 'string', pattern: '^[a-z][a-z0-9-]*$', maxLength: 256 },
        id: { type: 'string', pattern: '\\S', maxLength: 256 },
      },
    },
    allowLayerReorder: { type: 'boolean' },
    desktopLayerControl: { enum: ['groups', 'button'] },
    projectionSwitcher: {
      type: 'boolean',
    },
    initialView: {
      type: 'object',
      additionalProperties: false,
      required: ['center', 'zoom', 'projection'],
      properties: {
        center: {
          type: 'array',
          items: [
            {
              type: 'number',
              minimum: -180,
              maximum: 180,
            },
            {
              type: 'number',
              minimum: -90,
              maximum: 90,
            },
          ],
          additionalItems: false,
          minItems: 2,
          maxItems: 2,
        },
        zoom: {
          type: 'number',
          minimum: 0,
          maximum: 22,
        },
        projection: {
          enum: ['mercator', 'globe'],
        },
      },
      allOf: [
        {
          if: {
            properties: {
              projection: {
                const: 'mercator',
              },
            },
          },
          then: {
            properties: {
              center: {
                type: 'array',
                items: [
                  {},
                  {
                    type: 'number',
                    minimum: -85.051129,
                    maximum: 85.051129,
                  },
                ],
                additionalItems: false,
                minItems: 2,
                maxItems: 2,
              },
            },
          },
        },
      ],
    },
    initialMapState: {
      type: 'object',
      additionalProperties: false,
      required: ['overlays'],
      properties: {
        base: layerIdSchema,
        overlays: {
          type: 'array',
          items: layerIdSchema,
          uniqueItems: true,
        },
      },
    },
    initialFeatureState: {
      type: 'object',
      additionalProperties: false,
      required: ['visible'],
      properties: {
        visible: {
          type: 'array',
          items: layerIdSchema,
          uniqueItems: true,
        },
      },
    },
    widgets: {
      type: 'object',
      additionalProperties: false,
      properties: {
        search: {
          type: 'object',
          additionalProperties: false,
          properties: { photonEndpoint: { type: 'string', pattern: '^https?://' }, pointZoom: { type: 'number', minimum: 0, maximum: 22 } },
        },
        measurement: {
          oneOf: [
            { type: 'boolean' },
            { type: 'object', additionalProperties: false, required: ['tools'],
              properties: { tools: { type: 'array', uniqueItems: true, minItems: 1, items: { enum: ['position', 'distance', 'area'] } } } },
          ],
        },
        graticule: {
          oneOf: [
            { type: 'boolean' },
            { type: 'object', additionalProperties: false, required: ['initiallyVisible'],
              properties: { initiallyVisible: { type: 'boolean' } } },
          ],
        },
        swipe: swipeWidgetSchema,
      },
    },
    editing: {
      type: 'object',
      additionalProperties: false,
      required: ['enabled', 'featureLayers'],
      properties: {
        enabled: { type: 'boolean' },
        featureLayers: {
          type: 'array',
          items: layerIdSchema,
          uniqueItems: true,
          minItems: 1,
        },
      },
    },
  },
} as const
