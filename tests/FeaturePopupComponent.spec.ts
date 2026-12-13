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

async function mountPopup(isCompact: boolean, editAction?: 'suggest' | 'edit') {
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
  const onSuggestChange = vi.fn()
  const root = document.createElement('div')
  document.body.append(root)
  app = createApp({
    render: () => h(FeaturePopup, { popup: popup.value, compact: compact.value, position: position.value,
      choiceCount: 2, onClose, onBack, onZoom, editAction, onEditFeature: onSuggestChange }),
  })
  app.mount(root)
  await nextTick()
  return { root, popup, compact, position, onClose, onBack, onZoom, onSuggestChange }
}

describe('FeaturePopup', () => {
  it('offers the contextual suggestion in expanded details only when allowed', async () => {
    const { root, onSuggestChange } = await mountPopup(true, 'suggest')
    expect(root.querySelector('.map-feature-popup__suggest')).toBeNull()
    root.querySelector<HTMLButtonElement>('.map-feature-popup__toggle')!.click()
    await nextTick()
    const action = root.querySelector<HTMLButtonElement>('.map-feature-popup__suggest')!
    expect(action.textContent?.trim()).toBe('Suggest a change')
    action.click()
    expect(onSuggestChange).toHaveBeenCalledOnce()
  })

  it('labels direct editing differently from submitting a proposal', async () => {
    const { root, onSuggestChange } = await mountPopup(false, 'edit')
    const action = root.querySelector<HTMLButtonElement>('.map-feature-popup__suggest')!
    expect(action.textContent?.trim()).toBe('Edit feature')
    action.click()
    expect(onSuggestChange).toHaveBeenCalledOnce()
  })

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

  it('moves by the captured pointer delta, ignoring other pointers and releases', async () => {
    const { root } = await mountPopup(false)
    const panel = root.querySelector<HTMLElement>('.map-feature-popup')!
    const grip = root.querySelector<HTMLButtonElement>('.map-feature-popup__grip')!
    const setPointerCapture = vi.fn()
    Object.defineProperty(grip, 'setPointerCapture', { value: setPointerCapture })
    Object.defineProperties(root, { clientWidth: { value: 500 }, clientHeight: { value: 350 } })
    Object.defineProperties(panel, {
      offsetParent: { value: root }, offsetLeft: { value: 100 }, offsetTop: { value: 80 },
      offsetWidth: { value: 200 }, offsetHeight: { value: 120 },
    })
    const fire = (type: string, pointerId: number, x: number, y: number) => {
      grip.dispatchEvent(new PointerEvent(type, { pointerId, isPrimary: true, clientX: x, clientY: y, button: 0 }))
    }
    fire('pointerdown', 1, 120, 110)
    fire('pointermove', 2, 200, 200)
    await nextTick()
    expect(panel.classList.contains('map-feature-popup--moved')).toBe(false)
    expect(setPointerCapture).toHaveBeenCalledWith(1)
    fire('pointermove', 1, 220, 160)
    await nextTick()
    expect(panel.style.left).toBe('200px')
    expect(panel.style.top).toBe('130px')
    fire('pointerup', 1, 220, 160)
    fire('pointermove', 1, 350, 260)
    await nextTick()
    expect(panel.style.left).toBe('200px')
    expect(panel.style.top).toBe('130px')
  })

  it('lets the grip move and clamp the card without following the anchor, and Home resets it', async () => {
    const { root, position } = await mountPopup(false)
    const panel = root.querySelector<HTMLElement>('.map-feature-popup')!
    const grip = root.querySelector<HTMLButtonElement>('.map-feature-popup__grip')!
    Object.defineProperties(root, { clientWidth: { value: 400 }, clientHeight: { value: 270 } })
    Object.defineProperties(panel, {
      offsetParent: { value: root },
      offsetLeft: { get: () => parseFloat(panel.style.left) || 100 },
      offsetTop: { get: () => parseFloat(panel.style.top) || 80 },
      offsetWidth: { value: 200 },
      offsetHeight: { value: 120 },
    })
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await nextTick()
    expect(panel.style.left).toBe('112px')
    expect(panel.classList.contains('map-feature-popup--moved')).toBe(true)

    for (let i = 0; i < 10; i += 1) {
      grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }))
      await nextTick()
    }
    expect(panel.style.left).toBe('192px')
    position.value = { x: 25, y: 30 }
    await nextTick()
    expect(panel.style.left).toBe('192px')
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    await nextTick()
    expect(panel.classList.contains('map-feature-popup--moved')).toBe(false)
    expect(panel.style.left).toBe('8px')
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
    expect(root.querySelector('.map-feature-popup__title')?.textContent).toBe('The wreck')
    expect(root.querySelector('h3')).toBeNull()
    expect(root.querySelector('.map-feature-popup__header button[aria-label]')).not.toBeNull()
    expect(root.querySelector('.map-feature-popup__body p')?.textContent).toBe('More information')
    expect(root.querySelector('img')).not.toBeNull()
    compact.value = true
    await nextTick()
    expect(root.querySelector('.map-feature-popup__toggle')).not.toBeNull()
    expect(root.querySelector('img')).toBeNull()
  })

  it('keeps the title and close control in the header and zoom action in the footer', async () => {
    const { root, compact } = await mountPopup(false)
    const title = root.querySelector('.map-feature-popup__title')!
    const header = root.querySelector('.map-feature-popup__header')!
    const footer = root.querySelector('.map-feature-popup__footer')!
    expect(title.parentElement).toBe(header)
    expect(header.querySelector('.map-feature-popup__close')?.getAttribute('aria-label')).toBeTruthy()
    expect(footer.querySelector('.map-feature-popup__zoom')).not.toBeNull()
    compact.value = true
    await nextTick()
    expect(root.querySelector('.map-feature-popup__title')?.textContent).toBe('The wreck')
    expect(root.querySelector('h3')).toBeNull()
  })
})
