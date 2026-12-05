import { createMap } from './runtime/createMap'
import type { MapInstance } from './runtime/types'

export function initializeMapElements(
  root: ParentNode = document,
): MapInstance[] {
  const maps: MapInstance[] = []

  for (const container of root.querySelectorAll<HTMLElement>('.cartofile')) {
    const mapDefinition = container.dataset.mapDefinition?.trim()
    const profile = container.dataset.mapProfile?.trim()
    const featureDefinition = container.dataset.featureDefinition?.trim()
    if (!mapDefinition) {
      renderInitializationError(container, 'Map definition attribute is missing.')
      continue
    }
    if (!profile) {
      renderInitializationError(container, 'Map profile attribute is missing.')
      continue
    }

    try {
      const map = createMap(container, {
        mapDefinition,
        profile,
        ...(container.hasAttribute('data-map-sync-url') ? { syncUrl: true } : {}),
        ...(featureDefinition ? { featureDefinition } : {}),
      })
      maps.push(map)
      void map.ready.catch(() => {
        // The runtime renders configuration and startup errors in this container.
      })
    } catch (error) {
      renderInitializationError(
        container,
        error instanceof Error ? error.message : 'Map could not be initialized.',
      )
    }
  }

  return maps
}

function renderInitializationError(container: HTMLElement, message: string) {
  const alert = document.createElement('p')
  alert.className = 'map-runtime-message map-runtime-message--error'
  alert.setAttribute('role', 'alert')
  alert.textContent = message
  container.replaceChildren(alert)
}
