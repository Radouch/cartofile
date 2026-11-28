import {
  baseParse,
  NodeTypes,
  parserOptions,
  type AttributeNode,
  type CompilerError,
  type DirectiveNode,
  type ElementNode,
  type ExpressionNode,
  type RootNode,
  type SourceLocation,
  type TemplateChildNode,
} from '@vue/compiler-dom'

import type {
  CompiledPopupTemplateV2,
  FeaturePopupLabelV2,
  FeaturePopupTemplateV2,
  LocalizedTextValueV2,
  PopupTemplateConditionV2,
  PopupTemplateElementNodeV2,
  PopupTemplateElementTagV2,
  PopupTemplateNodeV2,
  PopupTemplatePathExpressionV2,
  PopupTemplateRepeatV2,
  PopupTemplateTextNodeV2,
  PopupTemplateValueExpressionV2,
} from '../types'

const idPattern = /^[a-z][a-z0-9-]*$/
const pathPattern = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/
const classPattern = /^[A-Za-z_][A-Za-z0-9_-]*(?:\s+[A-Za-z_][A-Za-z0-9_-]*)*$/
const allowedElementTags = new Set<PopupTemplateElementTagV2 | 'a' | 'img'>([
  'h2',
  'h3',
  'h4',
  'p',
  'div',
  'span',
  'strong',
  'em',
  'br',
  'ul',
  'ol',
  'li',
  'a',
  'img',
])
const voidTags = new Set(['br', 'img'])

export const MAX_POPUP_TEMPLATE_BUNDLE_LENGTH = 128_000
export const MAX_POPUP_TEMPLATE_DEPTH = 12
export const MAX_POPUP_TEMPLATE_NODES = 500
export const MAX_POPUP_TEMPLATE_REPEAT_ITEMS = 20

export class PopupTemplateConfigurationError extends Error {
  constructor(
    readonly resourceUrl: string,
    readonly templateId: string,
    message: string,
    readonly location?: SourceLocation,
    options?: ErrorOptions,
  ) {
    const locationSuffix = location
      ? `:${location.start.line}:${location.start.column}`
      : ''
    super(`${resourceUrl} #${templateId}${locationSuffix}: ${message}`, options)
    this.name = 'PopupTemplateConfigurationError'
  }
}

interface ParseContext {
  readonly resourceUrl: string
  readonly templateId: string
  readonly labels: ReadonlySet<string>
  readonly scopes: readonly string[]
  readonly nodeCount: { value: number }
}

export function compilePopupTemplateBundle(
  source: string,
  resourceUrl: string,
  definitions: readonly FeaturePopupTemplateV2[],
  labels: readonly FeaturePopupLabelV2[] = [],
): ReadonlyMap<string, CompiledPopupTemplateV2> {
  if (source.length > MAX_POPUP_TEMPLATE_BUNDLE_LENGTH) {
    throw new PopupTemplateConfigurationError(
      resourceUrl,
      'bundle',
      `must not exceed ${MAX_POPUP_TEMPLATE_BUNDLE_LENGTH} characters`,
    )
  }

  const labelValues = new Map<string, LocalizedTextValueV2>()
  labels.forEach((label) => labelValues.set(label.id, label.value))
  const parsedErrors: CompilerError[] = []
  let root: RootNode
  try {
    root = baseParse(source, {
      ...parserOptions,
      whitespace: 'condense',
      onError(error) {
        parsedErrors.push(error)
      },
    })
  } catch (error) {
    throw new PopupTemplateConfigurationError(resourceUrl, 'bundle', 'must contain valid template markup', {
      start: { offset: 0, line: 1, column: 1 },
      end: { offset: 0, line: 1, column: 1 },
      source: '',
    }, { cause: error })
  }

  const parseError = parsedErrors[0]
  if (parseError) {
    throw new PopupTemplateConfigurationError(
      resourceUrl,
      'bundle',
      parseError.message,
      parseError.loc,
    )
  }

  const templateRoots = root.children.filter((node): node is ElementNode => {
    if (node.type === NodeTypes.COMMENT) return false
    if (node.type === NodeTypes.TEXT) return node.content.trim() !== ''
    return node.type === NodeTypes.ELEMENT
  })
  const templatesById = new Map<string, ElementNode>()
  for (const node of templateRoots) {
    if (node.tag !== 'template') {
      throw new PopupTemplateConfigurationError(resourceUrl, 'bundle', 'top-level content must be <template> elements', node.loc)
    }
    for (const prop of node.props) {
      if (prop.type !== NodeTypes.ATTRIBUTE || prop.name !== 'id') {
        throw new PopupTemplateConfigurationError(resourceUrl, 'bundle', 'template roots may only have an id attribute', prop.loc)
      }
    }
    const id = getStaticAttribute(node, 'id')
    if (!id || !idPattern.test(id)) {
      throw new PopupTemplateConfigurationError(resourceUrl, 'bundle', 'every template must have a valid id attribute', node.loc)
    }
    if (templatesById.has(id)) {
      throw new PopupTemplateConfigurationError(resourceUrl, id, 'must be unique', node.loc)
    }
    templatesById.set(id, node)
  }

  const definitionIds = new Set<string>()
  const compiled = new Map<string, CompiledPopupTemplateV2>()
  for (const definition of definitions) {
    if (definitionIds.has(definition.id)) {
      throw new PopupTemplateConfigurationError(resourceUrl, definition.id, 'is declared more than once')
    }
    definitionIds.add(definition.id)
    const rootElement = templatesById.get(definition.id)
    if (!rootElement) {
      throw new PopupTemplateConfigurationError(resourceUrl, definition.id, 'has no matching template element')
    }
    const context: ParseContext = {
      resourceUrl,
      templateId: definition.id,
      labels: new Set(labelValues.keys()),
      scopes: [],
      nodeCount: { value: 0 },
    }
    const nodes = compileChildren(rootElement.children, context, 0)
    compiled.set(definition.id, {
      id: definition.id,
      title: definition.title,
      labels: Object.fromEntries(labelValues),
      nodes,
    })
  }

  for (const templateId of templatesById.keys()) {
    if (!definitionIds.has(templateId)) {
      throw new PopupTemplateConfigurationError(resourceUrl, templateId, 'is not referenced by feature definition')
    }
  }

  return compiled
}

function compileChildren(
  children: readonly TemplateChildNode[],
  context: ParseContext,
  depth: number,
): readonly PopupTemplateNodeV2[] {
  if (depth > MAX_POPUP_TEMPLATE_DEPTH) {
    throw new PopupTemplateConfigurationError(
      context.resourceUrl,
      context.templateId,
      `must not be nested more than ${MAX_POPUP_TEMPLATE_DEPTH} levels`,
    )
  }

  const nodes: PopupTemplateNodeV2[] = []
  for (const child of children) {
    if (child.type === NodeTypes.COMMENT) continue
    if (child.type === NodeTypes.TEXT || child.type === NodeTypes.INTERPOLATION || child.type === NodeTypes.COMPOUND_EXPRESSION) {
      const textNode = compileTextNode(child, context)
      if (textNode) nodes.push(textNode)
      continue
    }
    if (child.type !== NodeTypes.ELEMENT) {
      throw templateError(context, child.loc, 'contains an unsupported template construct')
    }
    nodes.push(compileElement(child, context, depth))
  }
  return nodes
}

function compileElement(
  element: ElementNode,
  context: ParseContext,
  depth: number,
): PopupTemplateElementNodeV2 {
  context.nodeCount.value += 1
  if (context.nodeCount.value > MAX_POPUP_TEMPLATE_NODES) {
    throw templateError(context, element.loc, `must not contain more than ${MAX_POPUP_TEMPLATE_NODES} nodes`)
  }
  if (!allowedElementTags.has(element.tag as PopupTemplateElementTagV2 | 'a' | 'img')) {
    throw templateError(context, element.loc, `element <${element.tag}> is not allowed`)
  }

  let className: string | undefined
  let href: PopupTemplatePathExpressionV2 | undefined
  let src: PopupTemplatePathExpressionV2 | undefined
  let alt: PopupTemplateValueExpressionV2 | undefined
  let targetBlank = false
  let condition: PopupTemplateConditionV2 | undefined
  let repeat: PopupTemplateRepeatV2 | undefined

  for (const prop of element.props) {
    if (prop.type === NodeTypes.ATTRIBUTE) {
      if (prop.name === 'class') {
        className = requireStaticAttributeValue(prop, context)
        if (!classPattern.test(className)) throw templateError(context, prop.loc, 'class must contain only static class tokens')
        continue
      }
      if (prop.name === 'target' && element.tag === 'a') {
        targetBlank = requireStaticAttributeValue(prop, context) === '_blank'
        if (!targetBlank) throw templateError(context, prop.loc, 'links may only use target="_blank"')
        continue
      }
      if (prop.name === 'alt' && element.tag === 'img') {
        alt = { kind: 'literal', value: requireStaticAttributeValue(prop, context) }
        continue
      }
      throw templateError(context, prop.loc, `attribute "${prop.name}" is not allowed`)
    }

    const directive = prop as DirectiveNode
    if (directive.name === 'if') {
      if (condition || directive.arg || directive.modifiers.length > 0 || !directive.exp) {
        throw templateError(context, directive.loc, 'v-if must use one exists(path) condition')
      }
      condition = parseCondition(directive.exp, context)
      continue
    }
    if (directive.name === 'for') {
      if (repeat || directive.arg || directive.modifiers.length > 0 || !directive.exp) {
        throw templateError(context, directive.loc, 'v-for must use one item in path expression')
      }
      repeat = parseRepeat(directive.exp, context)
      continue
    }
    if (directive.name === 'bind') {
      if (
        directive.modifiers.length > 0 ||
        !directive.arg ||
        directive.arg.type !== NodeTypes.SIMPLE_EXPRESSION ||
        !directive.arg.isStatic ||
        !directive.exp
      ) {
        throw templateError(context, directive.loc, 'bindings must use a static attribute name and a property path')
      }
      const name = directive.arg.content
      if (name === 'href' && element.tag === 'a') {
        href = { kind: 'path', path: parsePath(directive.exp, context) }
        continue
      }
      if (name === 'src' && element.tag === 'img') {
        src = { kind: 'path', path: parsePath(directive.exp, context) }
        continue
      }
      if (name === 'alt' && element.tag === 'img') {
        alt = parseValueExpression(directive.exp, context)
        continue
      }
      throw templateError(context, directive.loc, `binding ":${name}" is not allowed on <${element.tag}>`)
    }
    throw templateError(context, directive.loc, `directive "${directive.rawName ?? directive.name}" is not allowed`)
  }

  if (element.tag === 'a' && !href) throw templateError(context, element.loc, 'links require a :href binding')
  if (element.tag === 'a' && !targetBlank) throw templateError(context, element.loc, 'links require target="_blank"')
  if (element.tag === 'img' && !src) throw templateError(context, element.loc, 'images require a :src binding')
  if (element.tag === 'img' && !alt) throw templateError(context, element.loc, 'images require alt or :alt')
  if (voidTags.has(element.tag) && element.children.length > 0) {
    throw templateError(context, element.loc, `<${element.tag}> cannot contain children`)
  }
  if (element.tag !== 'a' && element.tag !== 'img' && (href || src || alt || targetBlank)) {
    throw templateError(context, element.loc, `URL, image, and target attributes are not allowed on <${element.tag}>`)
  }

  const childContext = repeat ? { ...context, scopes: [...context.scopes, repeat.item] } : context
  return {
    type: 'element',
    tag: element.tag as PopupTemplateElementTagV2 | 'a' | 'img',
    ...(className ? { className } : {}),
    children: compileChildren(element.children, childContext, depth + 1),
    ...(condition ? { condition } : {}),
    ...(repeat ? { repeat } : {}),
    ...(href ? { href } : {}),
    ...(src ? { src } : {}),
    ...(alt ? { alt } : {}),
    ...(targetBlank ? { targetBlank } : {}),
  }
}

function compileTextNode(
  node: Extract<TemplateChildNode, { type: NodeTypes.TEXT | NodeTypes.INTERPOLATION | NodeTypes.COMPOUND_EXPRESSION }>,
  context: ParseContext,
): PopupTemplateTextNodeV2 | undefined {
  if (node.type === NodeTypes.TEXT) {
    if (node.content.trim() === '') return undefined
    return { type: 'text', parts: [node.content] }
  }
  if (node.type === NodeTypes.INTERPOLATION) {
    return { type: 'text', parts: [parseValueExpression(node.content, context)] }
  }

  const parts: PopupTemplateTextNodeV2['parts'][number][] = []
  for (const child of node.children) {
    if (typeof child === 'string') {
      if (child !== '') parts.push(child)
    } else if (typeof child === 'symbol') {
      continue
    } else if (child.type === NodeTypes.TEXT) {
      if (child.content !== '') parts.push(child.content)
    } else if (child.type === NodeTypes.INTERPOLATION) {
      parts.push(parseValueExpression(child.content, context))
    } else if (child.type === NodeTypes.SIMPLE_EXPRESSION) {
      parts.push(parseValueExpression(child, context))
    } else {
      throw templateError(context, node.loc, 'contains an unsupported text expression')
    }
  }
  return parts.length > 0 ? { type: 'text', parts } : undefined
}

function parseValueExpression(
  expression: ExpressionNode,
  context: ParseContext,
): PopupTemplateValueExpressionV2 {
  const content = getExpressionContent(expression, context).trim()
  const labelMatch = /^text\(\s*["']([a-z][a-z0-9-]*)["']\s*\)$/.exec(content)
  if (labelMatch) {
    const id = labelMatch[1]!
    if (!context.labels.has(id)) throw templateError(context, expression.loc, `references unknown popup label "${id}"`)
    return { kind: 'label', id }
  }

  const fragments = content.split('|').map((part) => part.trim())
  if (fragments.length > 2) throw templateError(context, expression.loc, 'supports only one formatter')
  const path = parsePathText(fragments[0] ?? '', context, expression.loc)
  const format = fragments[1] ?? 'text'
  if (format !== 'text' && format !== 'localized' && format !== 'number') {
    throw templateError(context, expression.loc, `formatter "${format}" is not supported`)
  }
  return { kind: 'path', path, format }
}

function parseCondition(expression: ExpressionNode, context: ParseContext): PopupTemplateConditionV2 {
  const match = /^exists\(\s*([^()]+?)\s*\)$/.exec(getExpressionContent(expression, context).trim())
  if (!match) throw templateError(context, expression.loc, 'v-if must use exists(path)')
  return { path: parsePathText(match[1]!, context, expression.loc) }
}

function parseRepeat(expression: ExpressionNode, context: ParseContext): PopupTemplateRepeatV2 {
  const match = /^([A-Za-z_][A-Za-z0-9_]*)\s+in\s+(.+)$/.exec(getExpressionContent(expression, context).trim())
  if (!match) throw templateError(context, expression.loc, 'v-for must use item in path')
  const item = match[1]!
  if (context.scopes.includes(item)) throw templateError(context, expression.loc, `repeat variable "${item}" is already in use`)
  const fragments = match[2]!.split('|').map((part) => part.trim())
  if (fragments.length > 2 || (fragments[1] && fragments[1] !== 'localized')) {
    throw templateError(context, expression.loc, 'v-for supports only the localized formatter')
  }
  return {
    item,
    path: parsePathText(fragments[0]!, context, expression.loc),
    ...(fragments[1] ? { format: 'localized' as const } : {}),
  }
}

function parsePath(expression: ExpressionNode, context: ParseContext): string {
  return parsePathText(getExpressionContent(expression, context), context, expression.loc)
}

function getExpressionContent(expression: ExpressionNode, context: ParseContext): string {
  if (expression.type !== NodeTypes.SIMPLE_EXPRESSION) {
    throw templateError(context, expression.loc, 'only simple property expressions are allowed')
  }
  return expression.content
}

function parsePathText(
  value: string,
  context: ParseContext,
  location: SourceLocation,
  requireKnownRoot = true,
): string {
  const path = value.trim()
  if (!pathPattern.test(path)) throw templateError(context, location, `"${path}" is not a valid property path`)
  const root = path.split('.')[0]!
  if (requireKnownRoot && root !== 'properties' && !context.scopes.includes(root)) {
    throw templateError(context, location, `property path must start with properties or a repeat variable`)
  }
  return path
}

function getStaticAttribute(element: ElementNode, name: string): string | undefined {
  const prop = element.props.find((candidate): candidate is AttributeNode => candidate.type === NodeTypes.ATTRIBUTE && candidate.name === name)
  return prop?.value?.content
}

function requireStaticAttributeValue(attribute: AttributeNode, context: ParseContext): string {
  if (!attribute.value) throw templateError(context, attribute.loc, `attribute "${attribute.name}" requires a value`)
  return attribute.value.content
}

function templateError(context: ParseContext, location: SourceLocation, message: string): PopupTemplateConfigurationError {
  return new PopupTemplateConfigurationError(context.resourceUrl, context.templateId, message, location)
}
