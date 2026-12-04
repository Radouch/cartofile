import { createApp, nextTick } from 'vue'
import { expect, it } from 'vitest'
import MeasurementPanel from '@/runtime/components/MeasurementPanel.vue'

it('measures a route across the dateline, converts units, and clears on mode change', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(MeasurementPanel, { getCenter: () => undefined })
  const panel = app.mount(host) as InstanceType<typeof MeasurementPanel>
  try {
    expect(panel.addPoint([0, 0])).toBe(false)
    host.querySelector('button')!.click()
    await nextTick()
    expect(host.querySelector('button')!.getAttribute('aria-expanded')).toBe('true')
    host.querySelector<HTMLInputElement>('input[type=radio][value=distance]')!.click()
    await nextTick()
    panel.addPoint([179, 0])
    panel.addPoint([-179, 0])
    await nextTick()
    expect(host.querySelector('output')!.textContent).toMatch(/^222.* km$/)
    const unit = host.querySelector('select')!
    unit.value = 'nmi'
    unit.dispatchEvent(new Event('change'))
    await nextTick()
    expect(host.querySelector('output')!.textContent).toMatch(/^120.* nmi$/)
    host.querySelector<HTMLInputElement>('input[type=radio][value=area]')!.click()
    await nextTick()
    expect(host.querySelector('output')!.textContent).toBe('')
    for (const point of [[179, 0], [-179, 0], [-179, 1]] as const) panel.addPoint([...point])
    await nextTick()
    expect(host.querySelector('output')!.textContent).toMatch(/^12,36.* km²$/)
  } finally {
    app.unmount()
    host.remove()
  }
})

it('starts with the first allowed tool and its units', async () => {
  const host = document.createElement('div')
  const app = createApp(MeasurementPanel, { getCenter: () => undefined, tools: ['area', 'distance'] })
  app.mount(host)
  try {
    host.querySelector('button')!.click()
    await nextTick()
    const modes = [...host.querySelectorAll<HTMLInputElement>('input[type=radio]')]
    expect(modes.map(option => option.value)).toEqual(['area', 'distance'])
    expect(modes.find(option => option.checked)?.value).toBe('area')
    expect(host.querySelector('select')!.value).toBe('km²')
  } finally {
    app.unmount()
  }
})
