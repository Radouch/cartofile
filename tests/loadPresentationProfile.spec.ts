import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  loadPresentationProfile,
  ProfileConfigurationError,
} from '@/runtime/configuration/loadPresentationProfile'

const validProfile = {
  schemaVersion: 3,
  id: 'valid-profile',
  interactionMode: 'cooperative',
  projectionSwitcher: true,
  initialView: {
    center: [14.4, 50.1],
    zoom: 8,
    projection: 'mercator',
  },
  initialMapState: { base: 'standard', overlays: ['overlay'] },
  widgets: {
    swipe: {
      enabled: true,
      initiallyActive: true,
      initialPosition: 50,
      allowLayerSelection: true,
      left: { label: 'Before' },
      right: { label: 'After', base: 'alternate', overlays: ['overlay'] },
    },
  },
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

  it('accepts a custom compact breakpoint independently of the layer control mode', async () => {
    for (const desktopLayerControl of ['groups', 'button']) {
      const profile = { ...validProfile, desktopLayerControl, compactBreakpoint: 720 }
      fetchMock.mockResolvedValueOnce(response(JSON.stringify(profile)))
      await expect(loadPresentationProfile('/profile.json')).resolves.toEqual(profile)
    }
  })

  it('validates layer reordering and comparison caption options', async () => {
    for (const allowLayerReorder of [true, false]) {
      const profile = { ...validProfile, allowLayerReorder, widgets: { swipe: { enabled: true, left: { label: 'Before' } } } }
      fetchMock.mockResolvedValueOnce(response(JSON.stringify(profile)))
      await expect(loadPresentationProfile('/profile.json')).resolves.toEqual(profile)
    }
    fetchMock.mockResolvedValueOnce(response(JSON.stringify({ ...validProfile, allowLayerReorder: 'no' })))
    await expect(loadPresentationProfile('/profile.json')).rejects.toMatchObject({ configurationPath: '/allowLayerReorder' })
  })

  it('rejects invalid compact breakpoints at their configuration path', async () => {
    for (const compactBreakpoint of [0, -20, 600.5, '720']) {
      fetchMock.mockResolvedValueOnce(response(JSON.stringify({ ...validProfile, compactBreakpoint })))
      await expect(loadPresentationProfile('/profile.json')).rejects.toMatchObject({
        configurationPath: '/compactBreakpoint',
      })
    }
  })

  it('accepts a startup feature by stable id and rejects a blank id', async () => {
    const profile = { ...validProfile, initialFeature: { layerId: 'wrecks', id: '5' } }
    fetchMock.mockResolvedValueOnce(response(JSON.stringify(profile)))
    await expect(loadPresentationProfile('/profile.json')).resolves.toEqual(profile)
    fetchMock.mockResolvedValueOnce(response(JSON.stringify({ ...profile, initialFeature: { ...profile.initialFeature, id: '  ' } })))
    await expect(loadPresentationProfile('/profile.json')).rejects.toMatchObject({
      configurationPath: '/initialFeature/id',
    })
  })

  it('accepts a profile without widgets and permits minimal swipe configuration', async () => {
    const plainProfile = {
      schemaVersion: 3,
      id: 'plain-profile',
      interactionMode: 'direct' as const,
      projectionSwitcher: true,
      initialView: validProfile.initialView,
      initialMapState: { overlays: [] },
    }
    fetchMock.mockResolvedValueOnce(response(JSON.stringify(plainProfile)))
    await expect(loadPresentationProfile('/plain.json')).resolves.toEqual(plainProfile)

    const minimalSwipe = {
      ...plainProfile,
      widgets: { swipe: { enabled: true } },
    }
    fetchMock.mockResolvedValueOnce(response(JSON.stringify(minimalSwipe)))
    await expect(loadPresentationProfile('/minimal-swipe.json')).resolves.toEqual(minimalSwipe)
  })

  it('accepts a profile locale and localized swipe labels', async () => {
    const localizedProfile = {
      ...validProfile,
      locale: 'de',
      widgets: {
        swipe: {
          enabled: true,
          initiallyActive: true,
          left: {
            label: { en: 'Before', de: 'Vorher' },
          },
          right: {
            label: { en: 'After', de: 'Nachher' },
            overlays: ['overlay'],
          },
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

  it('reports nested swipe widget errors at their specific path', async () => {
    fetchMock.mockResolvedValueOnce(
      response(
        JSON.stringify({
          ...validProfile,
          widgets: {
            swipe: {
              ...validProfile.widgets.swipe,
              left: { label: '' },
            },
          },
        }),
      ),
    )

    await expect(loadPresentationProfile('/swipe.json')).rejects.toMatchObject({
      configurationPath: '/widgets/swipe/left/label',
    })

    fetchMock.mockResolvedValueOnce(
      response(
        JSON.stringify({
          ...validProfile,
          widgets: {
            swipe: {
              ...validProfile.widgets.swipe,
              initialPosition: 120,
            },
          },
        }),
      ),
    )

    await expect(loadPresentationProfile('/swipe-position.json')).rejects.toMatchObject({
      configurationPath: '/widgets/swipe/initialPosition',
    })

    fetchMock.mockResolvedValueOnce(
      response(
        JSON.stringify({
          ...validProfile,
          widgets: {
            swipe: {
              enabled: false,
              initiallyActive: true,
            },
          },
        }),
      ),
    )

    await expect(loadPresentationProfile('/swipe-disabled-active.json')).rejects.toMatchObject({
      configurationPath: '/widgets/swipe/initiallyActive',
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

  it('rejects outdated v1 and v2 presentation profile contracts', async () => {
    fetchMock.mockResolvedValueOnce(
      response(
        JSON.stringify({
          schemaVersion: 1,
          id: 'legacy',
          interactionMode: 'direct',
          projectionSwitcher: false,
          initialView: { center: [0, 0], zoom: 2, projection: 'mercator' },
          comparison: {
            enabled: true,
            left: { label: 'A', layers: ['a'] },
            right: { label: 'B', layers: ['b'] },
          },
        }),
      ),
    )
    await expect(loadPresentationProfile('/legacy-v1.json')).rejects.toBeInstanceOf(
      ProfileConfigurationError,
    )

    fetchMock.mockResolvedValueOnce(
      response(
        JSON.stringify({
          schemaVersion: 2,
          id: 'legacy-v2',
          interactionMode: 'direct',
          projectionSwitcher: true,
          initialView: { center: [0, 0], zoom: 2, projection: 'mercator' },
          mapPresentation: { type: 'single' },
          initialMapState: { overlays: [] },
        }),
      ),
    )
    await expect(loadPresentationProfile('/legacy-v2.json')).rejects.toBeInstanceOf(
      ProfileConfigurationError,
    )
  })
})

function response(body: string, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => body,
  } as Response
}
