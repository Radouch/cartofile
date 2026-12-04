import { createApp, nextTick } from 'vue'
import { expect, it } from 'vitest'
import MeasurementPanel from '@/runtime/components/MeasurementPanel.vue'

it('measures a route across the dateline, converts units, and clears on mode change', async () => {
  const host = document.createElement('div')
  const app = createApp(MeasurementPanel, { getCenter: () => undefined })
  const panel = app.mount(host) as InstanceType<typeof MeasurementPanel>
  try {
    expect(panel.addPoint([0, 0])).toBe(false)
    host.querySelector('button')!.click()
    await nextTick()
    const mode = host.querySelector('select')!
    mode.value = 'distance'
    mode.dispatchEvent(new Event('change'))
    await nextTick()
    panel.addPoint([179, 0])
    panel.addPoint([-179, 0])
    await nextTick()
    expect(host.querySelector('output')!.textContent).toMatch(/^222.* km$/)
    const unit = host.querySelectorAll('select')[1]!
    unit.value = 'nmi'
    unit.dispatchEvent(new Event('change'))
    await nextTick()
    expect(host.querySelector('output')!.textContent).toMatch(/^120.* nmi$/)
    mode.value = 'area'
    mode.dispatchEvent(new Event('change'))
    await nextTick()
    expect(host.querySelector('output')!.textContent).toBe('')
    for (const point of [[179, 0], [-179, 0], [-179, 1]] as const) panel.addPoint([...point])
    await nextTick()
    expect(host.querySelector('output')!.textContent).toMatch(/^12,36.* km²$/)
  } finally {
    app.unmount()
  }
})

it('starts with the first allowed tool and its units', async () => {
  const host = document.createElement('div')
  const app = createApp(MeasurementPanel, { getCenter: () => undefined, tools: ['area', 'distance'] })
  app.mount(host)
  try {
    host.querySelector('button')!.click()
    await nextTick()
    const [mode, unit] = host.querySelectorAll('select')
    expect([...mode!.options].map(option => option.value)).toEqual(['area', 'distance'])
    expect(mode!.value).toBe('area')
    expect(unit!.value).toBe('km²')
  } finally {
    app.unmount()
  }
})
