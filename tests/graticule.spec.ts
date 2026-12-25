import { describe, expect, it } from 'vitest'

import { createConfiguredStyle } from '@/runtime/maplibre/createConfiguredStyle'
import {
  createGraticule, formatAngle, GRATICULE_LAYER_IDS, graticuleCovers, type GraticuleView,
} from '@/runtime/maplibre/graticule'

const view = (center: [number, number], zoom: number, projection: 'mercator' | 'globe' = 'mercator'): GraticuleView =>
  ({ center, zoom, projection, width: 1200, height: 800 })
const labels = (graticule: ReturnType<typeof createGraticule>) => graticule.data.features.map(({ properties }) => properties.label)

describe('graticule', () => {
  it('makes the spacing finer with the zoom, and that of parallels also with the latitude', () => {
    const steps = (zoom: number, latitude = 0) => {
      const { longitudeStep, latitudeStep } = createGraticule(view([0, latitude], zoom))
      return [longitudeStep / 3600, latitudeStep / 3600]
    }
    expect(steps(1)).toEqual([30, 30])
    expect(steps(3)).toEqual([10, 10])
    expect(steps(3, 70)).toEqual([10, 5])
    expect(steps(8)[0]).toBe(0.5)
    expect(steps(22)[0]).toBe(1 / 3600)
  })

  it('covers the whole world once at low zooms', () => {
    const names = labels(createGraticule(view([0, 0], 1)))
    expect(names.filter((name) => /[EW]$/.test(name) || name === '180°')).toHaveLength(11)
    expect(names.filter((name) => name === '180°')).toHaveLength(1)
    expect(names).toEqual(expect.arrayContaining(['30° N', '60° S', '150° W', '0°']))
  })

  it('draws a limited number of lines around the view and follows the map', () => {
    const start = view([-91.8, 74.7], 9)
    const graticule = createGraticule(start)
    expect(graticule.data.features.length).toBeGreaterThan(10)
    expect(graticule.data.features.length).toBeLessThan(80)
    expect(graticuleCovers(graticule, start)).toBe(true)
    expect(graticuleCovers(graticule, view([-91.5, 74.7], 9))).toBe(true)
    expect(graticuleCovers(graticule, view([-85, 74.7], 9))).toBe(false)
    expect(graticuleCovers(graticule, view([-91.8, 74.7], 12))).toBe(false)
  })

  it('continues across the antimeridian and reaches all meridians near a pole of the globe', () => {
    const names = labels(createGraticule(view([179.9, 10], 7)))
    expect(names).toEqual(expect.arrayContaining(['179° E', '180°', '179° W']))
    const { box } = createGraticule(view([0, 84], 4, 'globe'))
    expect(box.east - box.west).toBe(360)
    expect(box.north).toBe(85)
  })

  it('writes degrees, minutes and seconds with a hemisphere', () => {
    const format = (degrees: number) => formatAngle(Math.round(degrees * 3600), 'E', 'W')
    expect([0, 30, -95.5, 10.0125, -180, 181].map(format))
      .toEqual(['0°', '30° E', '95° 30′ W', '10° 0′ 45″ E', '180°', '179° W'])
  })

  it('is part of the style only when offered, below the features and hidden until it is turned on', () => {
    const ids = (style: ReturnType<typeof createConfiguredStyle>) => style.layers.map(({ id }) => id)
    expect(ids(createConfiguredStyle([], 'mercator')).some((id) => id.includes('graticule'))).toBe(false)
    const style = createConfiguredStyle([], 'mercator', { visible: false })
    expect(ids(style).slice(-3)).toEqual([...GRATICULE_LAYER_IDS])
    expect(style.layers.slice(-3).map(({ layout }) => layout?.visibility)).toEqual(['none', 'none', 'none'])
  })
})
