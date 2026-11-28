import type {
  FeatureSelectionV1,
  PopupTemplateElementTagV2,
  PopupTemplateNodeV2,
  PopupTemplateValueExpressionV2,
  ResolvedFeatureLayerV2,
} from './types'
import { MAX_POPUP_TEMPLATE_REPEAT_ITEMS } from './configuration/popupTemplate'

export interface RenderedPopupElementV2 {
  readonly type: 'element'
  readonly tag: PopupTemplateElementTagV2
  readonly className?: string
  readonly children: readonly RenderedPopupNodeV2[]
}

export interface RenderedPopupLinkV2 {
  readonly type: 'link'
  readonly href: string
  readonly className?: string
  readonly children: readonly RenderedPopupNodeV2[]
}

export interface RenderedPopupImageV2 {
  readonly type: 'image'
  readonly src: string
  readonly alt: string
  readonly className?: string
}

export type RenderedPopupNodeV2 =
  | { readonly type: 'text'; readonly text: string }
  | RenderedPopupElementV2
  | RenderedPopupLinkV2
  | RenderedPopupImageV2

export interface RenderedFeaturePopupV2 {
  readonly title: string
  readonly nodes: readonly RenderedPopupNodeV2[]
}

interface PopupRenderContext {
  readonly properties: Readonly<Record<string, unknown>>
  readonly scopes: Readonly<Record<string, unknown>>
}

export function renderFeaturePopup(
  layer: ResolvedFeatureLayerV2,
  selection: FeatureSelectionV1,
  requestedLocale: string,
): RenderedFeaturePopupV2 {
  const context: PopupRenderContext = {
    properties: selection.properties,
    scopes: {},
  }
  const titleValue = getPathValue(context, layer.popup.title.field)
  const title = formatValue(titleValue, layer.popup.title.format, requestedLocale) || layer.title
  const nodes = renderNodes(layer.popup.nodes, context, layer, requestedLocale)

  return { title, nodes }
}

function renderNodes(
  nodes: readonly PopupTemplateNodeV2[],
  context: PopupRenderContext,
  layer: ResolvedFeatureLayerV2,
  requestedLocale: string,
): readonly RenderedPopupNodeV2[] {
  return nodes.flatMap((node) => renderNode(node, context, layer, requestedLocale))
}

function renderNode(
  node: PopupTemplateNodeV2,
  context: PopupRenderContext,
  layer: ResolvedFeatureLayerV2,
  requestedLocale: string,
): readonly RenderedPopupNodeV2[] {
  if (node.type === 'text') {
    const text = node.parts
      .map((part) =>
        typeof part === 'string'
          ? part
          : formatExpression(part, context, layer, requestedLocale),
      )
      .join('')
    return text ? [{ type: 'text', text }] : []
  }

  if (node.condition && !hasValue(getPathValue(context, node.condition.path))) return []
  if (node.repeat) {
    const rawCollection = getPathValue(context, node.repeat.path)
    const collection = node.repeat.format === 'localized'
      ? getLocalizedValue(rawCollection, requestedLocale)
      : rawCollection
    if (!Array.isArray(collection)) return []
    return collection.slice(0, MAX_POPUP_TEMPLATE_REPEAT_ITEMS).flatMap((item) =>
      renderNode(
        { ...node, repeat: undefined },
        {
          ...context,
          scopes: { ...context.scopes, [node.repeat!.item]: item },
        },
        layer,
        requestedLocale,
      ),
    )
  }

  if (node.tag === 'a') {
    const href = node.href ? resolveSafeUrl(getPathValue(context, node.href.path), layer.source.data) : undefined
    if (!href) return []
    return [
      {
        type: 'link',
        href,
        ...(node.className ? { className: node.className } : {}),
        children: renderNodes(node.children, context, layer, requestedLocale),
      },
    ]
  }

  if (node.tag === 'img') {
    const src = node.src ? resolveSafeUrl(getPathValue(context, node.src.path), layer.source.data) : undefined
    if (!src) return []
    return [
      {
        type: 'image',
        src,
        alt: node.alt
          ? formatExpression(node.alt, context, layer, requestedLocale)
          : '',
        ...(node.className ? { className: node.className } : {}),
      },
    ]
  }

  return [
    {
      type: 'element',
      tag: node.tag,
      ...(node.className ? { className: node.className } : {}),
      children: renderNodes(node.children, context, layer, requestedLocale),
    },
  ]
}

function formatExpression(
  expression: PopupTemplateValueExpressionV2,
  context: PopupRenderContext,
  layer: ResolvedFeatureLayerV2,
  locale: string,
): string {
  if (expression.kind === 'literal') return expression.value
  if (expression.kind === 'label') {
    const value = layer.popup.labels[expression.id]
    return value ? formatLocalizedText(value, locale) ?? '' : ''
  }
  return formatValue(getPathValue(context, expression.path), expression.format, locale) ?? ''
}

function getPathValue(context: PopupRenderContext, path: string): unknown {
  const segments = path.split('.')
  const root = segments.shift()
  let current: unknown = root === 'properties' ? context.properties : context.scopes[root ?? '']
  for (const segment of segments) {
    if (!isRecord(current)) return undefined
    current = current[segment]
  }
  return current
}

function formatValue(
  value: unknown,
  format: 'text' | 'localized' | 'number',
  locale: string,
): string | undefined {
  if (!hasValue(value)) return undefined
  if (format === 'number') {
    if (typeof value !== 'number') return undefined
    return new Intl.NumberFormat(locale).format(value)
  }
  if (format === 'localized') return formatLocalizedText(value, locale)
  return formatPrimitive(value)
}

function formatLocalizedText(value: unknown, locale: string): string | undefined {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  if (!isRecord(value)) return undefined
  return formatPrimitive(getLocalizedValue(value, locale))
}

function getLocalizedValue(value: unknown, locale: string): unknown {
  if (!isRecord(value)) return value
  const candidates = [locale, locale.split('-')[0], 'en']
  for (const candidate of candidates) {
    if (candidate in value) return value[candidate]
  }
  return undefined
}

function formatPrimitive(value: unknown): string | undefined {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : undefined
}

function resolveSafeUrl(value: unknown, baseUrl: string): string | undefined {
  if (typeof value !== 'string' || value.trim() === '') return undefined
  try {
    const url = new URL(value, baseUrl)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined
  } catch {
    return undefined
  }
}

function hasValue(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return false
  if (Array.isArray(value)) return value.some((item) => hasValue(item))
  if (isRecord(value)) return Object.values(value).some((item) => hasValue(item))
  return true
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
