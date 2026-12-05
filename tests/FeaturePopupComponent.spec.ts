import { createApp, h, nextTick, ref, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import FeaturePopup from '@/runtime/components/FeaturePopup.vue'
import type { RenderedFeaturePopupV2 } from '@/runtime/featurePopup'

let app: App | undefined

afterEach(() => {
  app?.unmount()
  app = undefined
  document.body.replaceChildren()
})

async function mountPopup(isCompact: boolean) {
  const title = 'The wreck'
  const popup = ref<RenderedFeaturePopupV2>({
    title,
    nodes: [
      { type: 'element', tag: 'h3', children: [{ type: 'text', text: title }] },
      { type: 'element', tag: 'p', children: [{ type: 'text', text: 'More information' }] },
      { type: 'image', src: '/photo.jpg', alt: 'Photo' },
    ],
  })
  const compact = ref(isCompact)
  const position = ref({ x: 100, y: 120 })
  const onClose = vi.fn()
  const onBack = vi.fn()
  const onZoom = vi.fn()
  const root = document.createElement('div')
  document.body.append(root)
  app = createApp({
    render: () => h(FeaturePopup, { popup: popup.value, compact: compact.value, position: position.value,
      choiceCount: 2, onClose, onBack, onZoom }),
  })
  app.mount(root)
  await nextTick()
  return { root, popup, compact, position, onClose, onBack, onZoom }
}

describe('FeaturePopup', () => {
  it('unfolds compact details without loading the photo before it is opened', async () => {
    const { root, onBack, onZoom, onClose } = await mountPopup(true)
    const toggle = root.querySelector<HTMLButtonElement>('.map-feature-popup__toggle')!
    expect(root.querySelector('h2')?.textContent).toBe('The wreck')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(document.getElementById(toggle.getAttribute('aria-controls')!)?.style.display).toBe('none')
    expect(root.querySelector('img')).toBeNull()
    toggle.click()
    await nextTick()
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(root.querySelector('h3')).toBeNull()
    expect(root.querySelector('img')?.getAttribute('src')).toBe('/photo.jpg')
    root.querySelector<HTMLButtonElement>('.map-feature-popup__zoom')!.click()
    root.querySelector<HTMLButtonElement>('.map-feature-popup__back')!.click()
    expect(onZoom).toHaveBeenCalledOnce()
    expect(onBack).toHaveBeenCalledOnce()
    toggle.click()
    await nextTick()
    expect(root.querySelector('img')).toBeNull()
    toggle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('keeps focus and expansion during map movement, but resets for a new selection', async () => {
    const { root, popup, position } = await mountPopup(true)
    const toggle = root.querySelector<HTMLButtonElement>('.map-feature-popup__toggle')!
    toggle.click()
    toggle.focus()
    position.value = { x: 200, y: 220 }
    await nextTick()
    expect(document.activeElement).toBe(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    popup.value = { title: 'Another wreck', nodes: [] }
    await nextTick()
    await nextTick()
    expect(root.querySelector('h2')?.textContent).toBe('Another wreck')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
  })

  it('keeps the original template visible on a wide map and switches based on its layout', async () => {
    const { root, compact } = await mountPopup(false)
    expect(root.querySelector('.map-feature-popup__toggle')).toBeNull()
    expect(root.querySelector('h3')?.textContent).toBe('The wreck')
    expect(root.querySelector('img')).not.toBeNull()
    compact.value = true
    await nextTick()
    expect(root.querySelector('.map-feature-popup__toggle')).not.toBeNull()
    expect(root.querySelector('img')).toBeNull()
  })
})
