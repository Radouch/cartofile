import { createApp, nextTick, type App } from 'vue'
import { describe, expect, it } from 'vitest'

import SwipeDivider from '@/runtime/components/SwipeDivider.vue'

describe('SwipeDivider', () => {
  it('exposes its position and comparison meaning', () => {
    const { app, divider } = mountDivider(42)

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
})

function mountDivider(modelValue: number, disabled = false): {
  app: App<Element>
  divider: HTMLElement
  updates: number[]
} {
  const updates: number[] = []
  const host = document.createElement('div')
  const app = createApp(SwipeDivider, {
    modelValue,
    disabled,
    leftLabel: 'OpenStreetMap',
    rightLabel: 'Hillshade',
    'onUpdate:modelValue': (value: number) => updates.push(value),
  })
  app.mount(host)

  const divider = host.firstElementChild
  if (!(divider instanceof HTMLElement)) throw new Error('Divider did not mount')

  return { app, divider, updates }
}
