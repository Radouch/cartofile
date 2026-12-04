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
