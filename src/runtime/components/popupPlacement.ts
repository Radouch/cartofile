import type { CSSProperties } from 'vue'

import type { FeatureScreenPositionV1 } from '../types'

/** Places a popup above the clicked place, or below it when there is more room there, inside the map. */
export function placeNear(
  element: HTMLElement | undefined,
  position: FeatureScreenPositionV1,
  selectionClearance = false,
): CSSProperties | undefined {
  const parent = element?.offsetParent
  if (!element || !(parent instanceof HTMLElement)) return undefined

  const gap = selectionClearance ? 28 : 12
  const parentWidth = parent.clientWidth
  const parentHeight = parent.clientHeight
  const aboveSpace = position.y - gap
  const belowSpace = parentHeight - position.y - gap
  // For a feature card, preserve the gap around its mark even when the photo and text are tall.
  const availableHeight = Math.max(100, Math.max(aboveSpace, belowSpace) - 8)
  const height = selectionClearance ? Math.min(element.offsetHeight, availableHeight) : element.offsetHeight
  const placeAbove = aboveSpace >= height + (selectionClearance ? 8 : 0) || aboveSpace >= belowSpace
  const top = placeAbove
    ? Math.max(8, position.y - height - gap)
    : Math.min(
        Math.max(8, parentHeight - height - 8),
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
    ...(selectionClearance ? { maxHeight: `min(24rem, calc(100% - 1rem), ${availableHeight}px)` } : {}),
  }
}

/** Clamp manual placement to the current map, including after resize or expansion. */
export function clampPopupPosition(
  element: HTMLElement | undefined,
  position: FeatureScreenPositionV1,
): FeatureScreenPositionV1 | undefined {
  const parent = element?.offsetParent
  if (!element || !(parent instanceof HTMLElement)) return
  const clamp = (value: number, room: number) => {
    const inset = Math.min(8, Math.max(0, room / 2))
    return Math.max(inset, Math.min(value, room - inset))
  }
  return {
    x: clamp(position.x, parent.clientWidth - element.offsetWidth),
    y: clamp(position.y, parent.clientHeight - element.offsetHeight),
  }
}
