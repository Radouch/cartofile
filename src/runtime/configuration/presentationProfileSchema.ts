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

const swipeSideSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['label', 'overlays'],
  properties: {
    label: {
      ...localizedTextValueSchema,
    },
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
} as const

const mapPresentationSchema = {
  type: 'object',
  oneOf: [
    {
      additionalProperties: false,
      required: ['type'],
      properties: {
        type: { const: 'single' },
      },
    },
    {
      additionalProperties: false,
      required: ['type', 'left', 'right'],
      properties: {
        type: { const: 'swipe' },
        left: swipeSideSchema,
        right: swipeSideSchema,
      },
    },
  ],
} as const

export const presentationProfileSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  $id: 'presentation-profile.v2.schema.json',
  title: 'CartoFile presentation profile v2',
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
    'mapPresentation',
    'initialMapState',
  ],
  properties: {
    $schema: {
      type: 'string',
      minLength: 1,
    },
    schemaVersion: {
      const: 2,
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
    mapPresentation: mapPresentationSchema,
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
