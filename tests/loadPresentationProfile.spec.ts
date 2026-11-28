import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  loadPresentationProfile,
  ProfileConfigurationError,
} from '@/runtime/configuration/loadPresentationProfile'

const validProfile = {
  schemaVersion: 2,
  id: 'valid-profile',
  interactionMode: 'cooperative',
  projectionSwitcher: true,
  initialView: {
    center: [14.4, 50.1],
    zoom: 8,
    projection: 'mercator',
  },
  mapPresentation: {
    type: 'swipe',
    left: { label: 'Before', overlays: ['overlay'] },
    right: { label: 'After', overlays: ['overlay'] },
  },
  initialMapState: { base: 'standard', overlays: ['overlay'] },
}

const fetchMock = vi.fn()

describe('loadPresentationProfile', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('resolves a relative resource and returns validated JSON', async () => {
    fetchMock.mockResolvedValue(response(JSON.stringify(validProfile)))

    await expect(
      loadPresentationProfile('../profiles/map.json', {
        baseUrl: 'https://example.test/maps/page.html',
      }),
    ).resolves.toEqual(validProfile)
    expect(fetchMock).toHaveBeenCalledWith('https://example.test/profiles/map.json', {
      signal: undefined,
    })
  })

  it('reports the invalid configuration path', async () => {
    fetchMock.mockResolvedValue(
      response(
        JSON.stringify({
          ...validProfile,
          initialView: { ...validProfile.initialView, projection: 'sphere' },
        }),
      ),
    )

    await expect(loadPresentationProfile('/profile.json')).rejects.toMatchObject({
      name: 'ProfileConfigurationError',
      configurationPath: '/initialView/projection',
      resourceUrl: 'http://localhost:3000/profile.json',
    })
  })

  it('accepts a click tolerance in whole pixels from 0 to 40', async () => {
    for (const clickTolerance of [0, 12, 40]) {
      const profile = { ...validProfile, clickTolerance }
      fetchMock.mockResolvedValueOnce(response(JSON.stringify(profile)))
      await expect(loadPresentationProfile('/profile.json')).resolves.toEqual(profile)
    }
  })

  it('rejects a click tolerance that is negative, too large or not whole', async () => {
    for (const clickTolerance of [-1, 41, 2.5, '8']) {
      fetchMock.mockResolvedValueOnce(response(JSON.stringify({ ...validProfile, clickTolerance })))
      await expect(loadPresentationProfile('/profile.json')).rejects.toMatchObject({
        name: 'ProfileConfigurationError',
        configurationPath: '/clickTolerance',
      })
    }
  })

  it('accepts a single presentation and permits shared overlay membership', async () => {
    const singleProfile = {
      ...validProfile,
      mapPresentation: { type: 'single' as const },
      initialMapState: { overlays: [] },
    }
    fetchMock.mockResolvedValue(response(JSON.stringify(singleProfile)))

    await expect(loadPresentationProfile('/single.json')).resolves.toEqual(singleProfile)
  })

  it('accepts a profile locale and localized swipe labels', async () => {
    const localizedProfile = {
      ...validProfile,
      locale: 'de',
      mapPresentation: {
        type: 'swipe' as const,
        left: {
          label: { en: 'Before', de: 'Vorher' },
          overlays: ['overlay'],
        },
        right: {
          label: { en: 'After', de: 'Nachher' },
          overlays: ['overlay'],
        },
      },
    }
    fetchMock.mockResolvedValue(response(JSON.stringify(localizedProfile)))

    await expect(loadPresentationProfile('/localized.json')).resolves.toEqual(localizedProfile)
  })

  it('reports an invalid profile locale at /locale', async () => {
    fetchMock.mockResolvedValue(
      response(
        JSON.stringify({
          ...validProfile,
          locale: 'not a locale',
        }),
      ),
    )

    await expect(loadPresentationProfile('/invalid-locale.json')).rejects.toMatchObject({
      configurationPath: '/locale',
    })
  })

  it('reports nested presentation errors at their specific path', async () => {
    fetchMock.mockResolvedValue(
      response(
        JSON.stringify({
          ...validProfile,
          mapPresentation: {
            ...validProfile.mapPresentation,
            left: { ...validProfile.mapPresentation.left, label: '' },
          },
        }),
      ),
    )

    await expect(loadPresentationProfile('/swipe.json')).rejects.toMatchObject({
      configurationPath: '/mapPresentation/left/label',
    })
  })

  it('reports missing properties at their expected path', async () => {
    const profileWithoutZoom = {
      ...validProfile,
      initialView: {
        center: validProfile.initialView.center,
        projection: validProfile.initialView.projection,
      },
    }
    fetchMock.mockResolvedValue(response(JSON.stringify(profileWithoutZoom)))

    await expect(loadPresentationProfile('/profile.json')).rejects.toMatchObject({
      configurationPath: '/initialView/zoom',
    })
  })

  it('enforces MapLibre zoom and projection-specific latitude limits', async () => {
    fetchMock.mockResolvedValueOnce(
      response(
        JSON.stringify({
          ...validProfile,
          initialView: { ...validProfile.initialView, zoom: 23 },
        }),
      ),
    )
    await expect(loadPresentationProfile('/zoom.json')).rejects.toMatchObject({
      configurationPath: '/initialView/zoom',
    })

    fetchMock.mockResolvedValueOnce(
      response(
        JSON.stringify({
          ...validProfile,
          initialView: { ...validProfile.initialView, center: [0, 90] },
        }),
      ),
    )
    await expect(loadPresentationProfile('/mercator-pole.json')).rejects.toMatchObject({
      configurationPath: '/initialView/center/1',
    })

    fetchMock.mockResolvedValueOnce(
      response(
        JSON.stringify({
          ...validProfile,
          initialView: {
            ...validProfile.initialView,
            center: [0, 90],
            projection: 'globe',
          },
        }),
      ),
    )
    await expect(loadPresentationProfile('/globe-pole.json')).resolves.toMatchObject({
      initialView: { center: [0, 90], projection: 'globe' },
    })
  })

  it('reports HTTP and malformed JSON failures', async () => {
    fetchMock.mockResolvedValueOnce(response('', 404))
    await expect(loadPresentationProfile('/missing.json')).rejects.toThrow('HTTP 404')

    fetchMock.mockResolvedValueOnce(response('{'))
    await expect(loadPresentationProfile('/invalid.json')).rejects.toThrow('must contain valid JSON')
  })

  it('does not accept the v1 comparison contract', async () => {
    fetchMock.mockResolvedValue(
      response(
        JSON.stringify({
          ...validProfile,
          schemaVersion: 1,
        }),
      ),
    )

    await expect(loadPresentationProfile('/v1.json')).rejects.toMatchObject({
      configurationPath: '/schemaVersion',
    })
  })

  it('wraps network failures with the resource URL', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network unavailable'))

    await expect(loadPresentationProfile('/profile.json')).rejects.toBeInstanceOf(
      ProfileConfigurationError,
    )
    await expect(loadPresentationProfile('/profile.json')).rejects.toThrow(
      'http://localhost:3000/profile.json /: could not be loaded',
    )
  })

  it('does not wrap an aborted request as a configuration failure', async () => {
    const abortError = new DOMException('Aborted', 'AbortError')
    fetchMock.mockRejectedValue(abortError)

    await expect(loadPresentationProfile('/profile.json')).rejects.toBe(abortError)
  })

  it('does not wrap an abort while reading the response body', async () => {
    const abortError = new DOMException('Aborted', 'AbortError')
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: vi.fn().mockRejectedValue(abortError),
    } as unknown as Response)

    await expect(loadPresentationProfile('/profile.json')).rejects.toBe(abortError)
  })
})

function response(body: string, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: vi.fn().mockResolvedValue(body),
  } as unknown as Response
}
