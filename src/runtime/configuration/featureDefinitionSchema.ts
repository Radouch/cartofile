const layerIdSchema = {
  type: 'string',
  pattern: '^[a-z][a-z0-9-]*$',
} as const

const propertyPathSchema = {
  type: 'string',
  pattern: '^[A-Za-z_][A-Za-z0-9_]*(?:\\.[A-Za-z_][A-Za-z0-9_]*)*$',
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

const colorSchema = {
  type: 'string',
  minLength: 1,
} as const

const circleStyleSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['type', 'color', 'radius'],
  properties: {
    type: { const: 'circle' },
    color: colorSchema,
    radius: { type: 'number', exclusiveMinimum: 0, maximum: 128 },
    strokeColor: colorSchema,
    strokeWidth: { type: 'number', minimum: 0, maximum: 32 },
  },
} as const

const iconStyleSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['type', 'image', 'fallback'],
  properties: {
    type: { const: 'icon' },
    image: { type: 'string', minLength: 1 },
    size: { type: 'number', exclusiveMinimum: 0, maximum: 8 },
    anchor: {
      enum: ['center', 'top', 'bottom', 'left', 'right'],
    },
    fallback: circleStyleSchema,
  },
} as const

const lineStyleSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['type', 'color', 'width'],
  properties: {
    type: { const: 'line' },
    color: colorSchema,
    width: { type: 'number', exclusiveMinimum: 0, maximum: 64 },
    dashArray: {
      type: 'array',
      items: { type: 'number', minimum: 0, maximum: 128 },
      minItems: 2,
      maxItems: 2,
    },
  },
} as const

const fillStyleSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['type', 'color'],
  properties: {
    type: { const: 'fill' },
    color: colorSchema,
    opacity: { type: 'number', minimum: 0, maximum: 1 },
    outlineColor: colorSchema,
    outlineWidth: { type: 'number', minimum: 0, maximum: 32 },
  },
} as const

const styleSchema = {
  oneOf: [circleStyleSchema, iconStyleSchema, lineStyleSchema, fillStyleSchema],
} as const

const popupValueSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['field', 'format'],
  properties: {
    field: propertyPathSchema,
    format: { enum: ['text', 'localized', 'number'] },
  },
} as const

const popupTemplateSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'title'],
  properties: {
    id: layerIdSchema,
    title: popupValueSchema,
  },
} as const

const popupLabelSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'value'],
  properties: {
    id: layerIdSchema,
    value: localizedTextValueSchema,
  },
} as const

export const featureDefinitionSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  $id: 'feature-definition.v2.schema.json',
  title: 'CartoFile feature definition v2',
  definitions: {
    localizedText: localizedTextSchema,
  },
  type: 'object',
  additionalProperties: false,
  required: ['schemaVersion', 'id', 'sources', 'popupTemplateBundle', 'popupTemplates', 'layers'],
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
    sources: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'type', 'data', 'attribution'],
        properties: {
          id: layerIdSchema,
          type: { const: 'geojson' },
          data: { type: 'string', minLength: 1 },
          attribution: { type: 'string', minLength: 1 },
        },
      },
    },
    popupTemplateBundle: {
      type: 'string',
      minLength: 1,
    },
    popupTemplates: {
      type: 'array',
      minItems: 1,
      items: popupTemplateSchema,
    },
    popupLabels: {
      type: 'array',
      items: popupLabelSchema,
    },
    layers: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'title', 'source', 'styles', 'legend', 'popupTemplate'],
        properties: {
          id: layerIdSchema,
          title: localizedTextValueSchema,
          source: layerIdSchema,
          popupTemplate: layerIdSchema,
          styles: {
            type: 'array',
            minItems: 1,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['id', 'geometry', 'style'],
              properties: {
                id: layerIdSchema,
                geometry: { enum: ['Point', 'LineString', 'Polygon'] },
                match: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['property', 'values'],
                  properties: {
                    property: {
                      type: 'string',
                      pattern: '^[A-Za-z_][A-Za-z0-9_]*$',
                    },
                    values: {
                      type: 'array',
                      minItems: 1,
                      uniqueItems: true,
                      items: {
                        oneOf: [
                          { type: 'string', minLength: 1 },
                          { type: 'number' },
                          { type: 'boolean' },
                        ],
                      },
                    },
                  },
                },
                style: styleSchema,
              },
            },
          },
          legend: {
            type: 'array',
            minItems: 1,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['id', 'label', 'ruleId'],
              properties: {
                id: layerIdSchema,
                label: localizedTextValueSchema,
                ruleId: layerIdSchema,
                description: localizedTextValueSchema,
              },
            },
          },
        },
      },
    },
  },
} as const
