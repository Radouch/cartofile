import { beforeEach, describe, expect, it, vi } from 'vitest'

const { createMap } = vi.hoisted(() => ({ createMap: vi.fn() }))

vi.mock('@/runtime/createMap', () => ({ createMap }))

import { initializeMapElements } from '@/initializeMapElements'

const errorText = (host: Element | undefined) =>
  host?.firstElementChild?.shadowRoot?.querySelector('[role="alert"]')?.textContent

describe('initializeMapElements', () => {
  beforeEach(() => {
    createMap.mockReset().mockImplementation(() => ({
      ready: Promise.resolve(),
      dispose: vi.fn(),
    }))
  })

  it('leaves map elements alone when importing the programmatic API', async () => {
    const container = document.createElement('div')
    container.className = 'cartofile'
    container.dataset.mapDefinition = 'map.json'
    container.dataset.mapProfile = 'profile.json'
    document.body.append(container)
    try {
      const api = await import('@/cartofile-api')
      expect(api.createMap).toBe(createMap)
      expect(createMap).not.toHaveBeenCalled()
    } finally {
      container.remove()
    }
  })

  it('initializes every element with its own profile', () => {
    const root = document.createElement('div')
    root.innerHTML = `
      <div class="cartofile" data-map-definition="./map.json" data-map-profile="./first.json"></div>
      <div class="cartofile" data-map-definition="./map.json" data-map-profile="./second.json"></div>
    `

    const maps = initializeMapElements(root)

    expect(maps).toHaveLength(2)
    expect(createMap).toHaveBeenNthCalledWith(1, root.children[0], {
      mapDefinition: './map.json',
      profile: './first.json',
    })
    expect(createMap).toHaveBeenNthCalledWith(2, root.children[1], {
      mapDefinition: './map.json',
      profile: './second.json',
    })
  })

  it('keeps a missing profile local to its container', () => {
    const root = document.createElement('div')
    root.innerHTML = `
      <div class="cartofile" data-map-definition="./map.json"></div>
      <div class="cartofile" data-map-definition="./map.json" data-map-profile="./valid.json"></div>
    `

    const maps = initializeMapElements(root)

    expect(maps).toHaveLength(1)
    expect(errorText(root.children[0])).toContain('Map profile attribute is missing')
    expect(createMap).toHaveBeenCalledOnce()
  })

  it('keeps a synchronous initialization failure local to one map', () => {
    createMap
      .mockImplementationOnce(() => {
        throw new Error('Invalid profile URL')
      })
      .mockImplementationOnce(() => ({ ready: Promise.resolve(), dispose: vi.fn() }))
    const root = document.createElement('div')
    root.innerHTML = `
      <div class="cartofile" data-map-definition="map" data-map-profile="bad"></div>
      <div class="cartofile" data-map-definition="map" data-map-profile="good"></div>
    `

    const maps = initializeMapElements(root)

    expect(maps).toHaveLength(1)
    expect(errorText(root.children[0])).toContain('Invalid profile URL')
    expect(createMap).toHaveBeenCalledTimes(2)
  })

  it('passes an optional stylesheet only to the map', () => {
    const root = document.createElement('div')
    root.innerHTML = '<div class="cartofile" data-map-definition="map.json" data-map-profile="profile.json" data-map-stylesheet="./theme.css"></div>'
    initializeMapElements(root)
    expect(createMap).toHaveBeenCalledWith(root.children[0], {
      mapDefinition: 'map.json', profile: 'profile.json', stylesheet: './theme.css',
    })
    expect(root.querySelector('link')).toBeNull()
  })

  it('is a no-op when the page has no map elements', () => {
    const maps = initializeMapElements(document.createElement('div'))

    expect(maps).toEqual([])
    expect(createMap).not.toHaveBeenCalled()
  })

  it('keeps a missing map definition local to its container', () => {
    const root = document.createElement('div')
    root.innerHTML = '<div class="cartofile" data-map-profile="./profile.json"></div>'

    expect(initializeMapElements(root)).toEqual([])
    expect(errorText(root.children[0])).toContain('Map definition attribute is missing')
    expect(createMap).not.toHaveBeenCalled()
  })
})
