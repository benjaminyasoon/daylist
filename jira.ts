import { noteColorPattern } from './model.ts'

export function objectValue(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

export function stringValue(value: unknown) {
  return typeof value === 'string' ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : ''
}

export function httpUrl(value: string) {
  if (!value || value.length > 2000) return null
  try {
    const url = new URL(value)
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password ? url : null
  } catch {
    return null
  }
}

export function jiraBrowseUrl(payload: unknown) {
  const issue = objectValue(objectValue(payload).issue)
  const direct = stringValue(issue.url)
  if (direct) return httpUrl(direct)
  const self = httpUrl(stringValue(issue.self))
  const key = stringValue(issue.key)
  const apiPath = self?.pathname.match(/^(.*)\/rest\/api\/(?:2|3|latest)\/issue\/[^/]+\/?$/)
  if (!self || !apiPath || !/^[\w-]{1,80}$/.test(key)) return null
  self.pathname = apiPath[1] + '/browse/' + encodeURIComponent(key)
  self.search = ''
  self.hash = ''
  return self
}

export function jiraIssueIdentity(payload: unknown) {
  const root = objectValue(payload)
  const issue = objectValue(root.issue)
  const flat = root.issue == null && (Boolean(stringValue(root.key)) || Object.hasOwn(root, 'fields'))
  const id = (stringValue(issue.id) || stringValue(root.issueId) || (flat ? stringValue(root.id) : '')).slice(0, 150)
  const key = (stringValue(issue.key) || stringValue(root.issueKey) || (flat ? stringValue(root.key) : '')).slice(0, 150)
  if (!id && !key) return null
  const site = (httpUrl(stringValue(issue.self)) ?? httpUrl(stringValue(issue.url)) ??
    (flat ? httpUrl(stringValue(root.self)) ?? httpUrl(stringValue(root.url)) : null))?.origin ?? ''
  return JSON.stringify([site, id ? 'id' : 'key', id || key])
}

const notesLimit = 10000
const richTags = /<\/?(?:p|div|span|strong|b|em|i|u|s|strike|br|a|ul|ol|li|blockquote|pre|code|h[1-6]|script|style|iframe)\b/i
const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const blockTags = new Map([
  ['paragraph', 'p'], ['bulletList', 'ul'], ['orderedList', 'ol'], ['listItem', 'li'], ['blockquote', 'blockquote']
])
const markTags = new Map([['strong', 'strong'], ['em', 'em'], ['underline', 'u'], ['strike', 's'], ['code', 'code']])

export function jiraNotes(value: unknown): { plain: string } | { html: string } | null {
  if (value == null) return { plain: '' }
  if (typeof value === 'string') {
    return richTags.test(value) ? { html: value.slice(0, 60000) } : { plain: value.slice(0, notesLimit) }
  }
  if (typeof value === 'number' || typeof value === 'boolean') return { plain: String(value) }
  const document = objectValue(value)
  if (document.type !== 'doc' || !Array.isArray(document.content)) return null

  let remaining = notesLimit
  let nodes = 0
  function visit(value: unknown, depth: number): string {
    if (depth > 64 || remaining <= 0 || ++nodes > 2500) return ''
    const node = objectValue(value)
    if (node.type === 'text') {
      const text = typeof node.text === 'string' ? node.text.slice(0, remaining) : ''
      remaining -= text.length
      let html = escapeHtml(text)
      if (!Array.isArray(node.marks)) return html
      for (const markValue of node.marks.slice(0, 12)) {
        const mark = objectValue(markValue)
        const attrs = objectValue(mark.attrs)
        const tag = markTags.get(stringValue(mark.type))
        if (tag) html = '<' + tag + '>' + html + '</' + tag + '>'
        else if (mark.type === 'link') {
          const href = httpUrl(stringValue(attrs.href))
          if (href) html = '<a href="' + escapeHtml(href.href) + '">' + html + '</a>'
        } else if (mark.type === 'textColor') {
          const color = stringValue(attrs.color)
          if (noteColorPattern.test(color)) html = '<span style="color:' + color + '">' + html + '</span>'
        }
      }
      return html
    }
    if (node.type === 'hardBreak') return '<br>'
    if (node.type === 'inlineCard' || node.type === 'blockCard') {
      const href = httpUrl(stringValue(objectValue(node.attrs).url))
      if (!href) return ''
      const label = href.href.slice(0, remaining)
      remaining -= label.length
      const link = '<a href="' + escapeHtml(href.href) + '">' + escapeHtml(label) + '</a>'
      return node.type === 'blockCard' ? '<p>' + link + '</p>' : link
    }
    let html = ''
    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        html += visit(child, depth + 1)
        if (remaining <= 0 || nodes >= 2500) break
      }
    }
    const tag = blockTags.get(stringValue(node.type))
    if (tag) return '<' + tag + '>' + html + '</' + tag + '>'
    if (node.type === 'heading') return '<p><strong>' + html + '</strong></p>'
    if (node.type === 'codeBlock') return '<pre><code>' + html + '</code></pre>'
    return html
  }
  return { html: visit(document, 0).slice(0, 60000) }
}
