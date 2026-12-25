import { createApp, h, nextTick, ref } from 'vue'
import { expect, it, vi } from 'vitest'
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

it('follows the mouse, lists segments, and starts again after a double click', async () => {
  const host = document.createElement('div')
  const draw = vi.fn()
  const app = createApp(MeasurementPanel, {
    getCenter: () => undefined, tools: ['distance'], onDraw: draw,
    project: ([lng, lat]: [number, number]) => ({ x: lng * 100, y: lat * 100 }),
  })
  const panel = app.mount(host) as InstanceType<typeof MeasurementPanel>
  const drawn = () => draw.mock.lastCall![0]
  const output = () => host.querySelector('output')!
  try {
    host.querySelector('button')!.click()
    panel.setPointer([1, 0])
    await nextTick()
    expect(draw).not.toHaveBeenCalled()

    panel.handleMapPoint([179, 0])
    panel.setPointer([-179, 0])
    await nextTick()
    // The visible value follows the mouse, while the announced one waits for a placed point.
    expect(host.querySelector('.map-measure__value')!.textContent).toMatch(/^222.* km$/)
    expect(output().textContent).toBe('')
    expect(drawn().live).toMatchObject({ label: '222.4 km' })
    expect(drawn().live.path.at(-1)).toEqual([181, 0])
    panel.setPointer(undefined)
    await nextTick()
    expect(drawn().live).toBeUndefined()

    panel.handleMapPoint([-179, 0])
    panel.handleMapPoint([-179, 1])
    panel.setPointer([-170, 1])
    await nextTick()
    expect(drawn().segments.map(({ label }: { label: string }) => label)).toEqual(['222.4 km', '111.2 km'])
    expect(output().textContent).toMatch(/^333.* km$/)

    // The second click of a double click is a few pixels off.
    panel.handleMapPoint([-178.97, 1])
    await nextTick()
    expect(drawn().live).toBeUndefined()
    expect(drawn().vertices).toHaveLength(3)
    expect(output().textContent).toMatch(/^333.* km$/)

    panel.handleMapPoint([10, 10])
    await nextTick()
    expect(drawn().vertices).toEqual([[10, 10]])

    panel.handleMapPoint([11, 10])
    panel.finish()
    host.querySelector<HTMLButtonElement>('.map-measure__actions button')!.click()
    await nextTick()
    expect(drawn().vertices).toEqual([[10, 10]])
    expect(drawn().live).toBeDefined()
  } finally {
    app.unmount()
  }
  expect(draw).toHaveBeenLastCalledWith(undefined)
})

it('keeps the measurement while another panel covers it', async () => {
  const host = document.createElement('div')
  const covered = ref(false)
  const panel = ref<InstanceType<typeof MeasurementPanel>>()
  const active = vi.fn()
  const app = createApp({
    render: () => h(MeasurementPanel, {
      ref: panel, getCenter: () => undefined, tools: ['distance'], covered: covered.value,
      onActive: active, onUncover: () => { covered.value = false },
    }),
  })
  app.mount(host)
  const trigger = host.querySelector('button')!
  try {
    trigger.click()
    panel.value!.handleMapPoint([0, 0])
    covered.value = true
    await nextTick()
    expect(host.querySelector('.map-measure')).toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    panel.value!.handleMapPoint([1, 0])
    trigger.click()
    await nextTick()
    expect(host.querySelector('output')!.textContent).toMatch(/^111.* km$/)
    expect(active.mock.calls).toEqual([[true]])
  } finally {
    app.unmount()
  }
})
