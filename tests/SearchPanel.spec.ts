import { createApp, nextTick } from 'vue'
import { expect, it, vi } from 'vitest'
import SearchPanel from '@/runtime/components/SearchPanel.vue'

it('keeps the input visible, searches only on submit, and closes after choosing a result', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
    features: [{ geometry: { type: 'Point', coordinates: [14.42, 50.08] }, properties: { name: 'Praha' } }],
  })))
  vi.stubGlobal('fetch', fetch)
  const onPlace = vi.fn()
  const app = createApp(SearchPanel, { layers: [], endpoint: 'https://example.test/api', onPlace })
  app.mount(host)
  try {
    const input = host.querySelector<HTMLInputElement>('input[type=search]')!
    const details = host.querySelector<HTMLElement>('.map-search__details')!
    expect(input).not.toBeNull()
    expect(details.style.display).toBe('none')
    input.focus()
    await nextTick()
    expect(details.style.display).not.toBe('none')
    host.querySelector<HTMLInputElement>('input[value=places]')!.click()
    input.value = 'Praha'
    input.dispatchEvent(new Event('input'))
    await nextTick()
    expect(fetch).not.toHaveBeenCalled()

    host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await vi.waitFor(() => expect(host.querySelector('.map-search__results button')).not.toBeNull())
    expect(fetch).toHaveBeenCalledOnce()
    expect(new URL(fetch.mock.calls[0]![0]).searchParams.get('q')).toBe('Praha')
    host.querySelector<HTMLButtonElement>('.map-search__results button')!.click()
    await nextTick()
    expect(onPlace).toHaveBeenCalledWith(expect.objectContaining({ title: 'Praha' }))
    expect(details.style.display).toBe('none')
    expect(document.activeElement).toBe(input)

    input.click()
    await nextTick()
    expect(details.style.display).not.toBe('none')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(details.style.display).toBe('none')
    expect(document.activeElement).toBe(input)
  } finally {
    app.unmount()
    host.remove()
    vi.unstubAllGlobals()
  }
})

it('lets visitors restrict a local search to one layer without changing the map', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const layer = (id: string, title: string) => ({
    id, title,
    source: { id, data: `https://example.test/${id}.json` },
    styles: [{ geometry: 'Point' }],
    popup: { title: { field: 'properties.title', format: 'text' }, nodes: [] },
  })
  const fetch = vi.fn(async (_url: string) => new Response(JSON.stringify({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', id: '1', geometry: { type: 'Point', coordinates: [0, 0] }, properties: { title: 'Expedition' } }],
  })))
  vi.stubGlobal('fetch', fetch)
  const onFeature = vi.fn()
  const app = createApp(SearchPanel, {
    layers: [layer('franklin', 'Franklin expedition'), layer('rescue', 'Rescue expeditions')],
    onFeature,
  })
  app.mount(host)
  try {
    const input = host.querySelector<HTMLInputElement>('input[type=search]')!
    const filter = host.querySelector('select')!
    const details = host.querySelector<HTMLElement>('.map-search__details')!
    expect(details.style.display).toBe('none')
    input.focus()
    await nextTick()
    expect(details.style.display).not.toBe('none')
    expect([...filter.options].map(option => option.textContent)).toEqual([
      'All layers', 'Franklin expedition', 'Rescue expeditions',
    ])
    expect(filter.value).toBe('')
    const changeLayer = (value: string) => {
      filter.value = value
      filter.dispatchEvent(new Event('change', { bubbles: true }))
    }
    changeLayer('rescue')
    input.value = 'expedition'
    input.dispatchEvent(new Event('input'))
    expect(fetch).not.toHaveBeenCalled()

    host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    const results = () => [...host.querySelectorAll('.map-search__results small')].map(e => e.textContent)
    await vi.waitFor(() => expect(results()).toEqual(['Rescue expeditions']))
    expect(fetch).toHaveBeenCalledOnce()
    expect(fetch.mock.calls[0]?.[0]).toBe('https://example.test/rescue.json')

    changeLayer('')
    await vi.waitFor(() => expect(results()).toEqual(['Franklin expedition', 'Rescue expeditions']))
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(onFeature).not.toHaveBeenCalled()

    changeLayer('franklin')
    await vi.waitFor(() => expect(results()).toEqual(['Franklin expedition']))
    host.querySelector<HTMLButtonElement>('.map-search__results button')!.click()
    expect(onFeature).toHaveBeenCalledWith(expect.objectContaining({ layerId: 'franklin' }))
  } finally {
    app.unmount()
    host.remove()
    vi.unstubAllGlobals()
  }
})
