import { describe, expect, it } from 'vitest'

import { createMapSurface } from '@/runtime/shadowStyles'

describe('isolated map surface', () => {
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
