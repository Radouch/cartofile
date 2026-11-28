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

const tiledLayerProperties = {
  id: layerIdSchema,
  title: localizedTextValueSchema,
  role: {
    enum: ['base', 'overlay'],
  },
  type: {
    enum: ['raster-xyz', 'raster-wms', 'raster-wmts', 'hillshade'],
  },
  tiles: {
    type: 'array',
    items: {
      type: 'string',
      minLength: 1,
    },
    minItems: 1,
  },
  tileSize: {
    enum: [256, 512],
  },
  minZoom: {
    type: 'number',
    minimum: 0,
    maximum: 24,
  },
  maxZoom: {
    type: 'number',
    minimum: 0,
    maximum: 24,
  },
  scheme: {
    enum: ['xyz', 'tms'],
  },
  bounds: {
    type: 'array',
    items: [
      { type: 'number', minimum: -180, maximum: 180 },
      { type: 'number', minimum: -85.051129, maximum: 85.051129 },
      { type: 'number', minimum: -180, maximum: 180 },
      { type: 'number', minimum: -85.051129, maximum: 85.051129 },
    ],
    additionalItems: false,
    minItems: 4,
    maxItems: 4,
  },
  attribution: {
    type: 'string',
    minLength: 1,
  },
} as const

const rasterRenderingSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    opacity: { type: 'number', minimum: 0, maximum: 1 },
    saturation: { type: 'number', minimum: -1, maximum: 1 },
    contrast: { type: 'number', minimum: -1, maximum: 1 },
  },
} as const

const hillshadeRenderingSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    exaggeration: { type: 'number', minimum: 0, maximum: 1 },
    illuminationDirection: { type: 'number', minimum: 0, maximum: 359 },
    shadowColor: {
      type: 'string',
      pattern: '^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$',
    },
    highlightColor: {
      type: 'string',
      pattern: '^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$',
    },
    accentColor: {
      type: 'string',
      pattern: '^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$',
    },
  },
} as const

export const mapDefinitionSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  $id: 'map-definition.v2.schema.json',
  title: 'CartoFile map definition v2',
  definitions: {
    localizedText: localizedTextSchema,
  },
  type: 'object',
  additionalProperties: false,
  required: ['schemaVersion', 'id', 'layers'],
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
    defaultBase: layerIdSchema,
    layers: {
      type: 'array',
      minItems: 1,
      items: {
        oneOf: [
          {
            type: 'object',
            additionalProperties: false,
            required: ['id', 'title', 'role', 'type', 'tiles', 'attribution'],
            properties: {
              ...tiledLayerProperties,
              type: { const: 'raster-xyz' },
              rendering: rasterRenderingSchema,
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['id', 'title', 'role', 'type', 'tiles', 'attribution'],
            properties: {
              ...tiledLayerProperties,
              type: { const: 'raster-wms' },
              rendering: rasterRenderingSchema,
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['id', 'title', 'role', 'type', 'tiles', 'attribution'],
            properties: {
              ...tiledLayerProperties,
              type: { const: 'raster-wmts' },
              rendering: rasterRenderingSchema,
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['id', 'title', 'role', 'type', 'tiles', 'attribution', 'encoding'],
            properties: {
              ...tiledLayerProperties,
              type: { const: 'hillshade' },
              encoding: { enum: ['terrarium', 'mapbox'] },
              rendering: hillshadeRenderingSchema,
            },
          },
        ],
      },
    },
  },
} as const
