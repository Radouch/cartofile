import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { createMapSurface } from '@/runtime/shadowStyles'

describe('isolated map surface', () => {
  it('keeps bottom-left controls anchored when the polar notice is shown or dismissed', () => {
    const style = document.createElement('style')
    style.textContent = readFileSync('src/runtime/runtime.css', 'utf8')
    const map = document.createElement('div')
    map.className = 'map-presentation'
    map.innerHTML = '<div class="map-presentation__bottom-left"></div><div class="map-swipe-panel"></div>'
    document.head.append(style)
    document.body.append(map)
    try {
      const offsets = () => Array.from(map.children, el => getComputedStyle(el).bottom)
      const initial = offsets()
      expect(initial).toEqual([expect.stringMatching(/px$/), expect.stringMatching(/px$/)])
      map.classList.add('map-presentation--polar')
      expect(offsets()).toEqual(initial)
      map.classList.remove('map-presentation--polar')
      expect(offsets()).toEqual(initial)
    } finally {
      map.remove()
      style.remove()
    }
  })

  it('creates an independent map root and keeps custom CSS within it', () => {
    const a = document.createElement('div')
    const b = document.createElement('div')
    const outer = document.createElement('p')
    outer.className = 'franklin-photo'
    document.body.replaceChildren(outer, a, b)
    try {
      const first = createMapSurface(a, './popup.css')
      const second = createMapSurface(b)
      const mapA = first.host.shadowRoot!
      const mapB = second.host.shadowRoot!
      expect(mapA).not.toBe(mapB)
      expect(mapA.querySelector('link')?.href).toBe(new URL('./popup.css', document.baseURI).href)
      expect(mapB.querySelector('link')).toBeNull()
      expect(document.querySelector('link[href$="popup.css"]')).toBeNull()
      expect(first.mount.getRootNode()).toBe(mapA)
      expect(second.mount.getRootNode()).toBe(mapB)
      expect(outer.parentElement).toBe(document.body)
    } finally {
      document.body.replaceChildren()
    }
  })
})
