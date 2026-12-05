import mapLibreCss from 'maplibre-gl/dist/maplibre-gl.css?inline'
import measurementCss from './components/measurementPanel.css?inline'
import searchCss from './components/searchPanel.css?inline'
import runtimeCss from './runtime.css?inline'

const mapCss = `@layer cartofile { ${mapLibreCss}\n${runtimeCss}\n${measurementCss}\n${searchCss}\n}`
const sheets = new WeakMap<Document, CSSStyleSheet>()

function applyMapStyles(root: ShadowRoot): void {
  const doc = root.ownerDocument
  const Sheet = doc.defaultView?.CSSStyleSheet
  if (Sheet && 'adoptedStyleSheets' in root && typeof Sheet.prototype.replaceSync === 'function') {
    try {
      let sheet = sheets.get(doc)
      if (!sheet) {
        sheet = new Sheet()
        sheet.replaceSync(mapCss)
        sheets.set(doc, sheet)
      }
      root.adoptedStyleSheets = [sheet]
      return
    } catch {
      // Older environments can use an ordinary stylesheet in the same shadow root.
    }
  }
  const style = doc.createElement('style')
  style.textContent = mapCss
  root.append(style)
}

/** A child host keeps component ownership independent of the caller's element and allows clean disposal. */
export function createMapSurface(container: HTMLElement, stylesheet?: string | URL) {
  const doc = container.ownerDocument
  const host = doc.createElement('div')
  const root = host.attachShadow({ mode: 'open' })
  applyMapStyles(root)
  if (stylesheet) {
    const link = doc.createElement('link')
    link.rel = 'stylesheet'
    link.href = new URL(String(stylesheet), doc.baseURI).href
    root.append(link)
  }
  const mount = doc.createElement('div')
  mount.className = 'cartofile-surface'
  root.append(mount)
  container.replaceChildren(host)
  return { host, mount }
}
