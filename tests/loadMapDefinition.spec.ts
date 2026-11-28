import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  loadMapDefinition,
  MapDefinitionConfigurationError,
} from '@/runtime/configuration/loadMapDefinition'

const validDefinition = {
  schemaVersion: 2,
  id: 'valid-map',
  defaultBase: 'base',
  layers: [
    {
      id: 'base',
      title: 'Base',
      role: 'base',
      type: 'raster-xyz',
      tiles: ['./tiles/{z}/{x}/{y}.png'],
      attribution: 'Example',
    },
    {
      id: 'shade',
      title: 'Shade',
      role: 'overlay',
      type: 'hillshade',
      tiles: ['https://terrain.test/{z}/{x}/{y}.png'],
      attribution: 'Terrain',
      encoding: 'terrarium',
    },
  ],
}

const fetchMock = vi.fn()

describe('loadMapDefinition', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('validates the resource and resolves relative tile templates', async () => {
    fetchMock.mockResolvedValue(response(JSON.stringify(validDefinition)))

    const definition = await loadMapDefinition('./map.json', {
      baseUrl: 'https://example.test/config/maps/page.html',
    })

    expect(fetchMock).toHaveBeenCalledWith('https://example.test/config/maps/map.json', {
      signal: undefined,
    })
    expect(definition.layers[0]?.tiles).toEqual([
      'https://example.test/config/maps/tiles/{z}/{x}/{y}.png',
    ])
    expect(definition.defaultBase).toBe('base')
  })

  it('resolves relative tile templates against the final response URL', async () => {
    fetchMock.mockResolvedValue({
      ...response(JSON.stringify(validDefinition)),
      url: 'https://cdn.example.test/version/map.json',
    })

    const definition = await loadMapDefinition('https://example.test/map.json')

    expect(definition.layers[0]?.tiles).toEqual([
      'https://cdn.example.test/version/tiles/{z}/{x}/{y}.png',
    ])
  })

  it('resolves WMS and WMTS templates with their protocol-specific placeholders', async () => {
    fetchMock.mockResolvedValue({
      ...response(
        JSON.stringify({
          ...validDefinition,
          layers: [
            validDefinition.layers[0],
            {
              id: 'wms',
              title: 'WMS',
              role: 'overlay',
              type: 'raster-wms',
              tiles: ['./wms?bbox={bbox-epsg-3857}&width=256&height=256'],
              tileSize: 256,
              attribution: 'WMS provider',
            },
            {
              id: 'wmts',
              title: 'WMTS',
              role: 'base',
              type: 'raster-wmts',
              tiles: ['./wmts/{z}/{y}/{x}.jpg'],
              tileSize: 256,
              attribution: 'WMTS provider',
            },
          ],
        }),
      ),
      url: 'https://cdn.example.test/version/map.json',
    })

    const definition = await loadMapDefinition('https://example.test/map.json')

    expect(definition.layers[1]?.tiles).toEqual([
      'https://cdn.example.test/version/wms?bbox={bbox-epsg-3857}&width=256&height=256',
    ])
    expect(definition.layers[2]?.tiles).toEqual([
      'https://cdn.example.test/version/wmts/{z}/{y}/{x}.jpg',
    ])
  })

  it('reports duplicate IDs and invalid tile templates with exact paths', async () => {
    fetchMock.mockResolvedValueOnce(
      response(
        JSON.stringify({
          ...validDefinition,
          layers: [validDefinition.layers[0], { ...validDefinition.layers[1], id: 'base' }],
        }),
      ),
    )
    await expect(loadMapDefinition('/duplicate.json')).rejects.toMatchObject({
      configurationPath: '/layers/1/id',
    })

    fetchMock.mockResolvedValueOnce(
      response(
        JSON.stringify({
          ...validDefinition,
          layers: [{ ...validDefinition.layers[0], tiles: ['https://example.test/tiles.png'] }],
        }),
      ),
    )
    await expect(loadMapDefinition('/template.json')).rejects.toMatchObject({
      configurationPath: '/layers/0/tiles/0',
    })
  })

  it('requires the WMS BBOX and WMTS XYZ placeholders', async () => {
    fetchMock.mockResolvedValueOnce(
      response(
        JSON.stringify({
          ...validDefinition,
          layers: [
            validDefinition.layers[0],
            {
              id: 'wms',
              title: 'WMS',
              role: 'overlay',
              type: 'raster-wms',
              tiles: ['https://example.test/wms'],
              attribution: 'WMS provider',
            },
          ],
        }),
      ),
    )
    await expect(loadMapDefinition('/wms-template.json')).rejects.toMatchObject({
      configurationPath: '/layers/1/tiles/0',
    })

    fetchMock.mockResolvedValueOnce(
      response(
        JSON.stringify({
          ...validDefinition,
          layers: [
            validDefinition.layers[0],
            {
              id: 'wmts',
              title: 'WMTS',
              role: 'overlay',
              type: 'raster-wmts',
              tiles: ['https://example.test/wmts/{z}/{x}'],
              attribution: 'WMTS provider',
            },
          ],
        }),
      ),
    )
    await expect(loadMapDefinition('/wmts-template.json')).rejects.toMatchObject({
      configurationPath: '/layers/1/tiles/0',
    })
  })

  it('requires a base layer and valid zoom ordering', async () => {
    fetchMock.mockResolvedValueOnce(
      response(
        JSON.stringify({
          ...validDefinition,
          layers: [{ ...validDefinition.layers[0], role: 'overlay' }],
        }),
      ),
    )
    await expect(loadMapDefinition('/overlay-only.json')).rejects.toMatchObject({
      configurationPath: '/layers',
    })

    fetchMock.mockResolvedValueOnce(
      response(
        JSON.stringify({
          ...validDefinition,
          layers: [{ ...validDefinition.layers[0], minZoom: 10, maxZoom: 5 }],
        }),
      ),
    )
    await expect(loadMapDefinition('/zoom.json')).rejects.toMatchObject({
      configurationPath: '/layers/0/minZoom',
    })
  })

  it('validates the optional default base without inferring source coverage', async () => {
    fetchMock.mockResolvedValueOnce(
      response(
        JSON.stringify({
          ...validDefinition,
          defaultBase: 'shade',
        }),
      ),
    )
    await expect(loadMapDefinition('/overlay-default.json')).rejects.toMatchObject({
      configurationPath: '/defaultBase',
    })

    fetchMock.mockResolvedValueOnce(
      response(
        JSON.stringify({
          ...validDefinition,
          defaultBase: 'missing',
        }),
      ),
    )
    await expect(loadMapDefinition('/missing-default.json')).rejects.toMatchObject({
      configurationPath: '/defaultBase',
    })

    fetchMock.mockResolvedValueOnce(
      response(
        JSON.stringify({
          ...validDefinition,
          layers: [
            validDefinition.layers[0],
            {
              ...validDefinition.layers[1],
              id: 'same-service-overlay',
              role: 'overlay',
              tiles: validDefinition.layers[0].tiles,
            },
          ],
        }),
      ),
    )
    await expect(loadMapDefinition('/duplicate-service.json')).resolves.toMatchObject({
      layers: [{ id: 'base' }, { id: 'same-service-overlay' }],
    })
  })

  it('reports schema, HTTP, malformed JSON, and network failures', async () => {
    fetchMock.mockResolvedValueOnce(
      response(
        JSON.stringify({
          ...validDefinition,
          schemaVersion: 1,
        }),
      ),
    )
    await expect(loadMapDefinition('/schema.json')).rejects.toMatchObject({
      configurationPath: '/schemaVersion',
    })

    fetchMock.mockResolvedValueOnce(response('', 404))
    await expect(loadMapDefinition('/missing.json')).rejects.toThrow('HTTP 404')

    fetchMock.mockResolvedValueOnce(response('{'))
    await expect(loadMapDefinition('/invalid.json')).rejects.toThrow('must contain valid JSON')

    fetchMock.mockRejectedValueOnce(new TypeError('Offline'))
    await expect(loadMapDefinition('/offline.json')).rejects.toBeInstanceOf(
      MapDefinitionConfigurationError,
    )
  })

  it('rejects hillshade colors before MapLibre startup', async () => {
    fetchMock.mockResolvedValue(
      response(
        JSON.stringify({
          ...validDefinition,
          layers: [
            validDefinition.layers[0],
            {
              ...validDefinition.layers[1],
              rendering: { shadowColor: 'not-a-color' },
            },
          ],
        }),
      ),
    )

    await expect(loadMapDefinition('/color.json')).rejects.toMatchObject({
      configurationPath: '/layers/1/rendering/shadowColor',
    })
  })

  it('preserves request cancellation', async () => {
    const abortError = new DOMException('Aborted', 'AbortError')
    fetchMock.mockRejectedValue(abortError)

    await expect(loadMapDefinition('/map.json')).rejects.toBe(abortError)
  })
})

function response(body: string, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: vi.fn().mockResolvedValue(body),
  } as unknown as Response
}
