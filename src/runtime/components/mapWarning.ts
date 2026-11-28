import type { UiMessageKey } from '../localization/catalog'
import type { MapWarningKind } from '../maplibre/viewportController'

/** The localized text shown for each kind of non-fatal map warning. */
export const mapWarningMessageKeys: Readonly<Record<MapWarningKind, UiMessageKey>> = {
  tiles: 'map.tileWarning',
  featureSymbols: 'map.featureSymbolWarning',
  map: 'map.warning',
}
