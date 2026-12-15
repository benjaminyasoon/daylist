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
  const issue = objectValue(objectValue(payload).issue)
  const id = stringValue(issue.id).slice(0, 150)
  const key = stringValue(issue.key).slice(0, 150)
  if (!id && !key) return null
  const site = (httpUrl(stringValue(issue.self)) ?? httpUrl(stringValue(issue.url)))?.origin ?? ''
  return JSON.stringify([site, id ? 'id' : 'key', id || key])
}

const notesLimit = 10000
const blockNodes = new Set(['paragraph', 'heading', 'blockquote', 'listItem', 'codeBlock', 'tableRow'])

export function jiraNotes(value: unknown): string | null {
  if (value == null) return ''
  if (typeof value === 'string') return value.slice(0, notesLimit)
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  const document = objectValue(value)
  if (document.type !== 'doc' || !Array.isArray(document.content)) return null
  let text = ''
  const append = (value: string) => { text += value.slice(0, notesLimit - text.length) }
  function visit(value: unknown, depth: number) {
    if (depth > 64 || text.length >= notesLimit) return
    const node = objectValue(value)
    if (node.type === 'text') {
      const label = typeof node.text === 'string' ? node.text : ''
      append(label)
      const mark = Array.isArray(node.marks) ? node.marks.map(objectValue).find(mark => mark.type === 'link') : undefined
      const href = stringValue(objectValue(mark?.attrs).href)
      if (httpUrl(href) && label !== href) append(' (' + href + ')')
    } else if (node.type === 'hardBreak') append('\n')
    else if (node.type === 'inlineCard' || node.type === 'blockCard') {
      const href = stringValue(objectValue(node.attrs).url)
      if (httpUrl(href)) append(href)
    } else if (Array.isArray(node.content)) {
      for (const child of node.content) {
        visit(child, depth + 1)
        if (text.length >= notesLimit) break
      }
    }
    if (typeof node.type === 'string' && blockNodes.has(node.type) && !text.endsWith('\n')) append('\n')
  }
  visit(document, 0)
  return text.trim()
}
