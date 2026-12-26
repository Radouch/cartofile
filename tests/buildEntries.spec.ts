// @vitest-environment node

import { build } from 'vite'
import { expect, it } from 'vitest'

it('publishes stable HTML and JavaScript entry points with a named createMap export', async () => {
  const result = await build({ build: { write: false }, logLevel: 'error' })
  const files = [result].flat().flatMap((bundle) => 'output' in bundle ? bundle.output : [])
  const entry = (path: string) => files.find((file) => file.fileName === path)

  expect(entry('assets/cartofile.js')).toMatchObject({ type: 'chunk', isEntry: true })
  expect(entry('assets/cartofile.css')).toMatchObject({ type: 'asset' })
  expect(entry('assets/cartofile-api.js')).toMatchObject({
    type: 'chunk',
    isEntry: true,
    exports: expect.arrayContaining(['createMap']),
  })
}, 30_000)
