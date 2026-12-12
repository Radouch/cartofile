import { createApp, nextTick, type App } from 'vue'
import { describe, expect, it } from 'vitest'

import SwipeDivider from '@/runtime/components/SwipeDivider.vue'

const captions = { leftLabel: 'OpenStreetMap', rightLabel: 'Hillshade' }

describe('SwipeDivider', () => {
  it('exposes its position and comparison meaning', () => {
    const { app, divider } = mountDivider(42, false, captions)

    expect(divider.getAttribute('role')).toBe('separator')
    expect(divider.getAttribute('aria-valuenow')).toBe('42')
    expect(divider.getAttribute('aria-valuetext')).toBe('42% OpenStreetMap, 58% Hillshade')
    app.unmount()
  })

  it('supports small and large keyboard steps', async () => {
    const { app, divider, updates } = mountDivider(50)

    divider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    divider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }))
    await nextTick()

    expect(updates).toEqual([52, 40])
    app.unmount()
  })

  it('clamps keyboard movement to the comparison bounds', async () => {
    const { app, divider, updates } = mountDivider(99)

    for (const key of ['ArrowRight', 'Home', 'End']) {
      divider.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    }
    await nextTick()

    expect(updates).toEqual([100, 0, 100])
    app.unmount()
  })

  it('is removed from the tab order while disabled', () => {
    const { app, divider } = mountDivider(50, true)

    expect(divider.getAttribute('aria-disabled')).toBe('true')
    expect(divider.getAttribute('tabindex')).toBe('-1')
    app.unmount()
  })

  it('renders only the captions provided for each side', () => {
    const hidden = mountDivider(50)
    expect(hidden.divider.querySelectorAll('.swipe-divider__side-label')).toHaveLength(0)
    expect(hidden.divider.getAttribute('aria-valuetext')).toBe('50% Left, 50% Right')
    hidden.app.unmount()

    const partial = mountDivider(50, false, { rightLabel: 'After' })
    expect(partial.divider.querySelector('.swipe-divider__side-label--left')).toBeNull()
    expect(partial.divider.querySelector('.swipe-divider__side-label--right')?.textContent).toBe('After')
    expect(partial.divider.getAttribute('aria-valuetext')).toBe('50% Left, 50% After')
    partial.app.unmount()

    const visible = mountDivider(50, false, captions)
    expect(visible.divider.querySelector('.swipe-divider__side-label--left')?.textContent).toBe('OpenStreetMap')
    expect(visible.divider.querySelector('.swipe-divider__side-label--right')?.textContent).toBe('Hillshade')
    visible.app.unmount()
  })

  it('marks the unavailable side at either divider edge', () => {
    const atStart = mountDivider(0, false, captions)
    const atEnd = mountDivider(100, false, captions)

    expect(atStart.divider.classList.contains('is-at-start')).toBe(true)
    expect(atEnd.divider.classList.contains('is-at-end')).toBe(true)
    atStart.app.unmount()
    atEnd.app.unmount()
  })
})

function mountDivider(modelValue: number, disabled = false, labels: Partial<typeof captions> = {}): {
  app: App<Element>
  divider: HTMLElement
  updates: number[]
} {
  const updates: number[] = []
  const host = document.createElement('div')
  const app = createApp(SwipeDivider, {
    modelValue,
    disabled,
    ...labels,
    'onUpdate:modelValue': (value: number) => updates.push(value),
  })
  app.mount(host)

  const divider = host.firstElementChild
  if (!(divider instanceof HTMLElement)) throw new Error('Divider did not mount')

  return { app, divider, updates }
}
