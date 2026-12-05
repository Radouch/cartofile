import 'bootstrap/dist/css/bootstrap.min.css'

import { initializeMapElements } from './initializeMapElements'

const maps = initializeMapElements()

function disposeMaps() {
  for (const map of maps) map.dispose()
}

window.addEventListener('pagehide', (event) => {
  if (!event.persisted) disposeMaps()
})
if (import.meta.hot) import.meta.hot.dispose(disposeMaps)
