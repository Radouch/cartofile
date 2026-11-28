import type { CSSProperties } from 'vue'

import type { FeatureScreenPositionV1 } from '../types'

/** Places a popup above the clicked place, or below it when there is more room there, inside the map. */
export function placeNear(element: HTMLElement | undefined, position: FeatureScreenPositionV1): CSSProperties | undefined {
  const parent = element?.offsetParent
  if (!element || !(parent instanceof HTMLElement)) return undefined

  const gap = 12
  const parentWidth = parent.clientWidth
  const parentHeight = parent.clientHeight
  const aboveSpace = position.y - gap
  const belowSpace = parentHeight - position.y - gap
  const placeAbove = aboveSpace >= element.offsetHeight || aboveSpace >= belowSpace
  const top = placeAbove
    ? Math.max(8, position.y - element.offsetHeight - gap)
    : Math.min(
        Math.max(8, parentHeight - element.offsetHeight - 8),
        position.y + gap,
      )
  const minLeft = 8
  const maxLeft = Math.max(minLeft, parentWidth - element.offsetWidth - 8)
  const left = Math.min(
    Math.max(minLeft, position.x - element.offsetWidth / 2),
    maxLeft,
  )

  return {
    left: `${left}px`,
    top: `${top}px`,
  }
}
