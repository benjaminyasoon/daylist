import express, { type Request, type Response, type NextFunction } from 'express'
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parseArgs } from 'node:util'
import sanitizeHtml from 'sanitize-html'
import { convert as htmlToText } from 'html-to-text'
import { httpUrl, jiraBrowseUrl, jiraIssueIdentity, jiraNotes, stringValue as asString } from './jira.ts'
import { completionSounds, defaultCompletionSound, defaultPersonalJiraMapping, defaultWorkspaceTheme, workspaceThemes, noteColorPattern, passwordRequirements, personalJiraFields, personalWebhookPath, initialMapping, localDate, tones, webhookPath, type List, type Mapping, type OrderMove, type PersonalJiraMapping, type Step, type Task, type User } from './model.ts'

const { values } = parseArgs({
  strict: false,
  options: { demo: { type: 'boolean' }, host: { type: 'string' }, port: { type: 'string' } }
})
const demo = (values.demo === true || process.env.DAYLIST_DEMO === '1') && process.env.NODE_ENV !== 'production'
const token = process.env.DAYLIST_JIRA_TOKEN || ''
const webhookOriginSetting = process.env.DAYLIST_JIRA_WEBHOOK_ORIGIN || ''
const webhookPublicUrl = httpUrl(webhookOriginSetting)
if (webhookOriginSetting && (!webhookPublicUrl || webhookPublicUrl.pathname !== '/' || webhookPublicUrl.search || webhookPublicUrl.hash)) {
  throw new Error('DAYLIST_JIRA_WEBHOOK_ORIGIN must be an HTTP or HTTPS origin without a path.')
}
const webhookOrigin = webhookPublicUrl?.origin ?? null
const signupDomains = (process.env.DAYLIST_SIGNUP_DOMAINS || '').split(',').map(domain => domain.trim().toLowerCase()).filter(Boolean)
const ttl = 60 * 60 * 24 * 7
const secure = process.env.DAYLIST_SECURE_COOKIE !== '0' && !demo
const file = process.env.DAYLIST_DB || (demo ? ':memory:' : 'data/daylist.sqlite')
if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
const db = new DatabaseSync(file)
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL, admin INTEGER NOT NULL DEFAULT 0, theme TEXT NOT NULL DEFAULT 'lavender', completionSound TEXT NOT NULL DEFAULT 'chime', completionSoundEnabled INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE IF NOT EXISTS lists (id INTEGER PRIMARY KEY, userId INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL, tone TEXT NOT NULL, inbox INTEGER NOT NULL DEFAULT 0, position INTEGER);
  CREATE UNIQUE INDEX IF NOT EXISTS user_inbox ON lists(userId) WHERE inbox = 1;
  CREATE TABLE IF NOT EXISTS list_members (
    listId INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK(role IN ('viewer', 'editor')),
    accepted INTEGER NOT NULL DEFAULT 0 CHECK(accepted IN (0, 1)),
    PRIMARY KEY (listId, userId)
  );
  CREATE INDEX IF NOT EXISTS list_members_user ON list_members(userId, accepted);
  CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY, listId INTEGER NOT NULL REFERENCES lists(id), title TEXT NOT NULL, due TEXT, done INTEGER NOT NULL DEFAULT 0, jiraKey TEXT, jiraUrl TEXT, position INTEGER);
  CREATE INDEX IF NOT EXISTS task_list ON tasks(listId);
  CREATE TABLE IF NOT EXISTS task_notes (taskId INTEGER PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE, notes TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS task_steps (id INTEGER PRIMARY KEY AUTOINCREMENT, taskId INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, title TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX IF NOT EXISTS steps_by_task ON task_steps(taskId, id);
  CREATE TABLE IF NOT EXISTS personal_jira (id INTEGER PRIMARY KEY, userId INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL, secret TEXT UNIQUE, mapping TEXT, time TEXT, result TEXT, deleted INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS personal_jira_imports (webhookId INTEGER NOT NULL REFERENCES personal_jira(id) ON DELETE CASCADE, issueId TEXT NOT NULL, taskId INTEGER REFERENCES tasks(id) ON DELETE SET NULL, PRIMARY KEY(webhookId, issueId));
  CREATE TABLE IF NOT EXISTS jira_delivery (id INTEGER PRIMARY KEY CHECK (id = 1), time TEXT NOT NULL, result TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS jira_imports (issueId TEXT PRIMARY KEY, taskId INTEGER REFERENCES tasks(id) ON DELETE SET NULL);
  CREATE TABLE IF NOT EXISTS sessions (digest TEXT PRIMARY KEY, userId INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS config (id INTEGER PRIMARY KEY CHECK (id = 1), mapping TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS deleted_id_floor (entity TEXT PRIMARY KEY, maxId INTEGER NOT NULL);
`)
const hasColumn = (table: string, field: string) => db.prepare('PRAGMA table_info(' + table + ')').all().some(column => column.name === field)
const publicUser = 'id, name, email, admin'
const taskColumns = 't.id, t.title, t.due, t.listId, t.done, t.jiraKey, t.jiraUrl, t.position'
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const salt = () => randomBytes(16).toString('hex')
const passwordHash = (password: string, value = salt()) => value + ':' + scryptSync(password, value, 64).toString('hex')
function equal(a: string, b: string) {
  const first = Buffer.from(a)
  const second = Buffer.from(b)
  return first.length === second.length && timingSafeEqual(first, second)
}
function fail(status: number, message: string): never { throw Object.assign(new Error(message), { status }) }
function transaction<T>(work: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
function reorderIds(ids: number[], input: OrderMove, item: 'List' | 'Task') {
  const { id, targetId, placement } = input
  if (!Number.isSafeInteger(id) || !Number.isSafeInteger(targetId) || id === targetId ||
      (placement !== 'before' && placement !== 'after')) fail(400, 'Choose two different items and a valid position.')
  if (!ids.includes(id) || !ids.includes(targetId)) fail(404, item + ' not found.')
  ids.splice(ids.indexOf(id), 1)
  ids.splice(ids.indexOf(targetId) + Number(placement === 'after'), 0, id)
  return ids
}
function inbox(userId: number) {
  return (db.prepare('SELECT id FROM lists WHERE userId = ? AND inbox = 1').get(userId) as { id: number }).id
}
function nextId(table: 'lists' | 'tasks') {
  return `(SELECT max(COALESCE(max(id),0),COALESCE((SELECT maxId FROM deleted_id_floor WHERE entity='${table}'),0))+1 FROM ${table})`
}
function rememberDeletedId(table: 'lists' | 'tasks', id: number) {
  db.prepare(`INSERT INTO deleted_id_floor VALUES(?,?)
    ON CONFLICT(entity) DO UPDATE SET maxId=max(maxId,excluded.maxId)`).run(table, id)
}
function createUser(name: string, email: string, password: string, admin = 0, sessionToken?: string) {
  return transaction(() => {
    if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) fail(409, 'That email already has an account. Sign in instead.')
    const hash = passwordHash(password)
    const id = Number(db.prepare('INSERT INTO users(name,email,password,admin) VALUES(?,?,?,?)').run(name, email, hash, admin).lastInsertRowid)
    db.prepare(`INSERT INTO lists(id,userId,name,tone,inbox) VALUES(${nextId('lists')},?, 'Inbox', 'purple', 1)`).run(id)
    if (sessionToken) saveSession(id, sessionToken)
    return id
  })
}
function accountEmail(value: unknown) {
  const email = required(value, 'Email', 200).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid email address.')
  return email
}
function userInput(input: Record<string, unknown>) {
  const name = required(input.name, 'Name', 80)
  const email = accountEmail(input.email)
  const password = typeof input.password === 'string' ? input.password : ''
  if (password.length < 12 || password.length > 128) fail(400, 'Use a password between 12 and 128 characters.')
  return { name, email, password }
}
function required(value: unknown, label: string, max = 300): string {
  const result = typeof value === 'string' ? value.trim() : ''
  if (!result || result.length > max) fail(400, label + ' must be between 1 and ' + max + ' characters.')
  return result
}
function dateValue(value: unknown): string | null {
  if (value == null || value === '') return null
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(400, 'Due date must use YYYY-MM-DD.')
  const parsed = new Date(value + 'T00:00:00Z')
  if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== value || value.startsWith('0000')) fail(400, 'Enter a valid due date.')
  return value
}
transaction(() => {
  if (!hasColumn('users', 'theme')) db.exec("ALTER TABLE users ADD COLUMN theme TEXT NOT NULL DEFAULT 'lavender'")
  if (!hasColumn('users', 'completionSound')) db.exec("ALTER TABLE users ADD COLUMN completionSound TEXT NOT NULL DEFAULT 'chime'")
  if (!hasColumn('users', 'completionSoundEnabled')) db.exec('ALTER TABLE users ADD COLUMN completionSoundEnabled INTEGER NOT NULL DEFAULT 1')
  if (!hasColumn('lists', 'emoji')) db.exec('ALTER TABLE lists ADD COLUMN emoji TEXT')
  if (!hasColumn('lists', 'position')) db.exec('ALTER TABLE lists ADD COLUMN position INTEGER')
  if (!hasColumn('tasks', 'position')) db.exec('ALTER TABLE tasks ADD COLUMN position INTEGER')
  if (!hasColumn('task_notes', 'html')) db.exec('ALTER TABLE task_notes ADD COLUMN html TEXT')
  if (!hasColumn('personal_jira', 'id')) {
    db.exec(`
      ALTER TABLE personal_jira RENAME TO old_personal_jira;
      ALTER TABLE personal_jira_imports RENAME TO old_personal_jira_imports;
      CREATE TABLE personal_jira (id INTEGER PRIMARY KEY, userId INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL, secret TEXT UNIQUE, mapping TEXT, time TEXT, result TEXT, deleted INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE personal_jira_imports (webhookId INTEGER NOT NULL REFERENCES personal_jira(id) ON DELETE CASCADE,
        issueId TEXT NOT NULL, taskId INTEGER REFERENCES tasks(id) ON DELETE SET NULL, PRIMARY KEY(webhookId, issueId));
      INSERT INTO personal_jira(userId,name,secret,mapping,time,result)
        SELECT userId,'Jira webhook',secret,mapping,time,result FROM old_personal_jira;
      INSERT INTO personal_jira_imports(webhookId,issueId,taskId)
        SELECT w.id,i.issueId,i.taskId FROM old_personal_jira_imports i JOIN personal_jira w ON w.userId=i.userId;
      DROP TABLE old_personal_jira_imports;
      DROP TABLE old_personal_jira;
    `)
  }
  if (!hasColumn('personal_jira', 'deleted')) db.exec('ALTER TABLE personal_jira ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0')
  db.exec('CREATE INDEX IF NOT EXISTS personal_jira_owner ON personal_jira(userId, id)')
})
const emojiSegments = new Intl.Segmenter()
function listEmoji(value: unknown): string | null {
  if (value == null || value === '') return null
  if (typeof value !== 'string' || value.length > 32 ||
      [...emojiSegments.segment(value)].length !== 1 ||
      !/\p{Extended_Pictographic}|^\p{Regional_Indicator}{2}$|^[#*0-9]\uFE0F?\u20E3$/u.test(value)) {
    fail(400, 'Enter a single emoji for the list.')
  }
  return value
}
function optionalIssueKey(value: unknown) {
  if (value === undefined) return null
  if (typeof value !== 'string' || value.length > 80) fail(400, 'The Jira issue key can contain up to 80 characters.')
  return value.trim() || null
}
function formattedNotes(input: string) {
  const html = sanitizeHtml(input, {
    allowedTags: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'span', 'ul', 'ol', 'li', 'a', 'blockquote', 'code', 'pre'],
    allowedAttributes: { a: ['href'], span: ['style'] },
    allowedStyles: { span: { color: [noteColorPattern] } },
    allowedSchemes: ['http', 'https'], allowProtocolRelative: false,
    exclusiveFilter: frame => frame.tag === 'a' && !httpUrl(frame.attribs.href ?? '') ? 'excludeTag' : false
  })
  const plain = htmlToText(html, { wordwrap: false, selectors: [{ selector: 'a', options: { ignoreHref: true } }] })
  return { plain, html: plain ? html : null }
}
function taskNotes(input: Record<string, unknown>) {
  if (Object.hasOwn(input, 'notesHtml')) {
    if (typeof input.notesHtml !== 'string' || input.notesHtml.length > 60000) fail(400, 'Formatted notes are too long.')
    const notes = formattedNotes(input.notesHtml)
    if (notes.plain.length > 10000) fail(400, 'Notes can contain up to 10,000 characters.')
    return notes
  }
  if (!Object.hasOwn(input, 'notes')) return undefined
  if (typeof input.notes !== 'string' || input.notes.length > 10000) fail(400, 'Notes can contain up to 10,000 characters.')
  return { plain: input.notes, html: null }
}
function writeNotes(taskId: number, notes: ReturnType<typeof taskNotes>) {
  if (!notes) return
  if (notes.plain === '') db.prepare('DELETE FROM task_notes WHERE taskId=?').run(taskId)
  else db.prepare(`INSERT INTO task_notes(taskId,notes,html) VALUES(?,?,?)
    ON CONFLICT(taskId) DO UPDATE SET notes=excluded.notes,html=excluded.html`).run(taskId, notes.plain, notes.html)
}
function ownedList(id: number, owner: number) {
  const list = db.prepare('SELECT * FROM lists WHERE id = ? AND userId = ?').get(id, owner) as List | undefined
  if (!list) fail(404, 'List not found.')
  return list
}
function workspaceLists(owner: number) {
  return db.prepare('SELECT * FROM lists WHERE userId=? ORDER BY position IS NULL, position, inbox DESC, id').all(owner) as List[]
}
const acceptedMembership = 'LEFT JOIN list_members m ON m.listId=l.id AND m.userId=? AND m.accepted=1'
const visibleList = '(l.userId=? OR m.userId IS NOT NULL)'
function editableList(id: number, user: number) {
  const list = db.prepare(`SELECT l.*,m.role AS access FROM lists l ${acceptedMembership} WHERE l.id=? AND ${visibleList}`)
    .get(user, id, user) as List | undefined
  if (!list) fail(404, 'List not found.')
  if (list.access === 'viewer') fail(403, 'You have view-only access to this list.')
  return list
}
function sharingRole(role: unknown) {
  if (role !== 'viewer' && role !== 'editor') fail(400, 'Choose Viewer or Editor.')
  return role
}
function addTask(listId: number, title: string, due: string | null, key: string | null = null, url: string | null = null) {
  return Number(db.prepare(`INSERT INTO tasks(id,listId,title,due,jiraKey,jiraUrl) VALUES(${nextId('tasks')},?,?,?,?,?)`)
    .run(listId, title, due, key, url).lastInsertRowid)
}
function editableTask(id: number, user: number) {
  const task = db.prepare(`SELECT ${taskColumns},l.userId AS listOwnerId,m.role AS access FROM tasks t JOIN lists l ON t.listId=l.id
    ${acceptedMembership} WHERE t.id=? AND ${visibleList}`)
    .get(user, id, user) as (Omit<Task, 'notes' | 'notesHtml' | 'steps'> & { listOwnerId: number; access: 'viewer' | 'editor' | null }) | undefined
  if (!task) fail(404, 'Task not found.')
  if (task.access === 'viewer') fail(403, 'You have view-only access to this list.')
  return task
}
const firstAdmin = () => db.prepare('SELECT ' + publicUser + ' FROM users WHERE admin = 1 ORDER BY id LIMIT 1').get() as User | undefined
if (!firstAdmin()) {
  if (demo) {
    const owner = createUser('Alex Morgan', 'alex@example.test', randomBytes(32).toString('hex'), 1)
    const list = db.prepare(`INSERT INTO lists(id,userId,name,tone) VALUES(${nextId('lists')},?,?,?)`)
    const work = Number(list.run(owner, 'Work', 'blue').lastInsertRowid)
    const personal = Number(list.run(owner, 'Personal', 'green').lastInsertRowid)
    const ops = Number(list.run(owner, 'IT Operations', 'orange').lastInsertRowid)
    const today = localDate()
    const next = new Date()
    next.setDate(next.getDate() + 3)
    const later = localDate(next)
    addTask(work, 'Review the weekly project updates', today)
    addTask(ops, 'Update onboarding checklist', today, 'OPS-142')
    addTask(personal, 'Book the team lunch', today)
    addTask(ops, 'Confirm access for new starter', later, 'OPS-148')
    addTask(work, 'Prepare notes for the planning session', later)
    addTask(inbox(owner), 'Order replacement laptop charger', null)
    addTask(inbox(owner), 'Renew meeting room equipment inventory', null)
    db.prepare('UPDATE tasks SET done = 1 WHERE id = ?').run(addTask(work, 'Share the agenda with the team', today))
  } else if (process.env.DAYLIST_ADMIN_EMAIL || process.env.DAYLIST_ADMIN_PASSWORD) {
    const input = userInput({ name: process.env.DAYLIST_ADMIN_NAME || 'Administrator', email: process.env.DAYLIST_ADMIN_EMAIL, password: process.env.DAYLIST_ADMIN_PASSWORD })
    createUser(input.name, input.email, input.password, 1)
  }
}

function mappingValue(payload: unknown, path: string) {
  if (!path) return undefined
  return path.split('.').reduce<unknown>((current, key) =>
    current && typeof current === 'object' && Object.hasOwn(current, key)
      ? (current as Record<string, unknown>)[key] : undefined, payload)
}
function getMapping(): Mapping {
  const saved = db.prepare('SELECT mapping FROM config WHERE id = 1').get() as { mapping: string } | undefined
  if (saved) return JSON.parse(saved.mapping)
  const owner = firstAdmin()
  if (!owner) fail(503, 'The shared Jira webhook requires an administrator account. Use a personal webhook.')
  return { ...initialMapping, ownerId: owner.id }
}
function checkedMapping(input: Record<string, unknown>): Mapping {
  const mapping: Mapping = { ...initialMapping, ownerId: Number(input.ownerId), prefix: input.prefix === true, listId: null, routes: [] }
  if (!Number.isSafeInteger(mapping.ownerId) || !db.prepare('SELECT id FROM users WHERE id = ?').get(mapping.ownerId)) fail(400, 'Choose a default owner.')
  for (const key of ['titlePath', 'duePath', 'idPath', 'keyPath', 'urlPath', 'projectPath', 'assigneePath'] as const) {
    const path = typeof input[key] === 'string' ? input[key].trim() : ''
    if ((!path && (key === 'titlePath' || key === 'idPath')) || (path && (path.length > 200 || !/^[\w-]+(\.[\w-]+)*$/.test(path)))) {
      fail(400, 'Enter valid dot-separated field paths for title, issue ID, and any optional fields.')
    }
    mapping[key] = path
  }
  if (input.listId != null) mapping.listId = ownedList(Number(input.listId), mapping.ownerId).id
  if (!Array.isArray(input.routes) || input.routes.length > 50) fail(400, 'Use up to 50 project rules.')
  const seen = new Set<string>()
  mapping.routes = input.routes.map(route => {
    const project = required(route?.project, 'Project key', 40).toUpperCase()
    if (seen.has(project)) fail(400, 'Use each project key only once.')
    seen.add(project)
    return { project, listId: ownedList(Number(route.listId), mapping.ownerId).id }
  })
  if (mapping.routes.length && !mapping.projectPath) fail(400, 'Enter the project field path to use routing rules.')
  return mapping
}
function identifyIssue(payload: unknown, mapping: Mapping) {
  return required(asString(mappingValue(payload, mapping.idPath)), 'Mapped issue ID', 150)
}
function mapIssueFields(payload: unknown, mapping: Pick<PersonalJiraMapping, 'titlePath' | 'keyPath' | 'urlPath' | 'prefix'>, fallbackUrl?: URL | null) {
  const summary = required(asString(mappingValue(payload, mapping.titlePath)), 'Mapped task title')
  const jiraKey = asString(mappingValue(payload, mapping.keyPath)).slice(0, 80) || null
  const title = required(mapping.prefix && jiraKey ? jiraKey + ' · ' + summary : summary, 'Task title')
  const rawUrl = asString(mappingValue(payload, mapping.urlPath))
  const url = rawUrl ? httpUrl(rawUrl) : fallbackUrl
  if (rawUrl && !url) fail(400, 'The mapped Jira link must be a valid HTTP or HTTPS URL.')
  return { title, jiraKey, jiraUrl: url?.href ?? null }
}

function mapTask(payload: unknown, mapping: Mapping, issueId: string | null = identifyIssue(payload, mapping)) {
  const fields = mapIssueFields(payload, mapping)
  const due = dateValue(mappingValue(payload, mapping.duePath))
  const assignee = asString(mappingValue(payload, mapping.assigneePath)).toLowerCase()
  const matched = assignee ? db.prepare('SELECT ' + publicUser + ' FROM users WHERE email = ?').get(assignee) as User | undefined : undefined
  const owner = matched ?? db.prepare('SELECT ' + publicUser + ' FROM users WHERE id = ?').get(mapping.ownerId) as User
  const project = asString(mappingValue(payload, mapping.projectPath)).toUpperCase()
  const route = mapping.routes.find(item => item.project === project)
  const destination = owner.id === mapping.ownerId ? route?.listId ?? mapping.listId : null
  const list = ownedList(destination ?? inbox(owner.id), owner.id)
  return { issueId, ...fields, due, owner: owner.name, listId: list.id, list: list.name }
}

type PersonalJira = { id: number; name: string; userId: number; secret: string | null; mapping: string | null; time: string | null; result: string | null }
function getPersonalJira(userId: number) {
  return db.prepare('SELECT * FROM personal_jira WHERE userId=? AND deleted=0 ORDER BY id LIMIT 1').get(userId) as PersonalJira | undefined
}
function personalMapping(settings?: PersonalJira): PersonalJiraMapping {
  return settings?.mapping ? { ...defaultPersonalJiraMapping, ...JSON.parse(settings.mapping) } : defaultPersonalJiraMapping
}
function checkedPersonalMapping(owner: number, input: Record<string, unknown>): PersonalJiraMapping {
  const mapping = { ...defaultPersonalJiraMapping, prefix: input.prefix === true, allowDuplicates: input.allowDuplicates === true }
  for (const [field] of personalJiraFields) {
    const path = typeof input[field] === 'string' ? input[field].trim() : ''
    if ((!path && field === 'titlePath') || (path && (path.length > 200 || !/^[\w-]+(\.[\w-]+)*$/.test(path)))) {
      fail(400, 'Enter a JSON path for the title and any optional fields.')
    }
    mapping[field] = path
  }
  if (input.listId != null) mapping.listId = ownedList(Number(input.listId), owner).id
  return mapping
}
function mapPersonalTask(payload: unknown, mapping: PersonalJiraMapping, owner: number) {
  const issueUrl = jiraBrowseUrl(payload)
  const fields = mapIssueFields(payload, mapping, mapping.urlPath === 'issue.url' ? issueUrl : null)
  const date = mappingValue(payload, mapping.duePath)
  const timestamp = typeof date === 'number' || (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(date))
  const parsed = timestamp ? new Date(date as number | string) : null
  const due = dateValue(parsed && Number.isFinite(+parsed)
    ? (typeof date === 'string' ? date.slice(0, 10) : parsed.toISOString().slice(0, 10))
    : date)
  const rawNotes = mappingValue(payload, mapping.notesPath)
  const importedNotes = jiraNotes(mapping.notesPath === 'issue.url' && !rawNotes ? issueUrl?.href : rawNotes)
  if (importedNotes === null) fail(400, 'Map Notes to text or a Jira rich-text description.')
  const notes = 'html' in importedNotes ? formattedNotes(importedNotes.html) : { plain: importedNotes.plain, html: null }
  const list = ownedList(mapping.listId ?? inbox(owner), owner)
  return { ...fields, due, notes: notes.plain.slice(0, 10000), notesHtml: notes.plain.length <= 10000 ? notes.html : null,
    listId: list.id, list: list.name }
}
function webhookDetails(settings: PersonalJira) {
  return {
    id: settings.id,
    name: settings.name,
    mapping: personalMapping(settings),
    path: settings.secret ? personalWebhookPath + '/' + settings.secret : null,
    lastDelivery: settings.time && settings.result ? { time: settings.time, result: settings.result } : null
  }
}
function personalJiraResponse(owner: number) {
  const rows = db.prepare('SELECT * FROM personal_jira WHERE userId=? AND deleted=0 ORDER BY id').all(owner) as PersonalJira[]
  const webhooks = rows.map(webhookDetails)
  return {
    ...(webhooks[0] ?? { mapping: defaultPersonalJiraMapping, path: null, lastDelivery: null }),
    webhooks,
    origin: webhookOrigin,
    lists: db.prepare('SELECT * FROM lists WHERE userId=? ORDER BY inbox DESC, name').all(owner)
  }
}
function ownedWebhook(owner: number, id: number) {
  const webhook = db.prepare('SELECT * FROM personal_jira WHERE userId=? AND id=? AND deleted=0').get(owner, id) as PersonalJira | undefined
  if (!webhook) fail(404, 'Webhook not found.')
  return webhook
}
function rotateWebhook(webhook: PersonalJira) {
  db.prepare('UPDATE personal_jira SET secret=?,time=NULL,result=NULL WHERE id=?')
    .run(randomBytes(32).toString('hex'), webhook.id)
  return webhookDetails(ownedWebhook(webhook.userId, webhook.id))
}
function firstWebhook(owner: number) {
  const webhook = getPersonalJira(owner)
  if (webhook) return webhook
  const id = Number(db.prepare('INSERT INTO personal_jira(userId,name) VALUES(?,?)').run(owner, 'Jira webhook').lastInsertRowid)
  return ownedWebhook(owner, id)
}
function personalWebhookSettings(secret: unknown) {
  if (typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(secret)) fail(404, 'Webhook not found.')
  const settings = db.prepare('SELECT * FROM personal_jira WHERE secret=? AND deleted=0').get(secret) as PersonalJira | undefined
  if (!settings) fail(404, 'Webhook not found.')
  return settings
}

const app = express()
app.disable('x-powered-by')
app.use((_req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' })
  next()
})
app.get('/healthz', (_req, res) => res.json({ ok: true }))
app.post(personalWebhookPath + '/:secret', (req, res, next) => {
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
  personalWebhookSettings(req.params.secret)
  next()
}, express.json({ limit: '1mb' }), (req, res) => {
  const secret = typeof req.params.secret === 'string' ? req.params.secret : ''
  const received = new Date().toISOString()
  const record = db.prepare('UPDATE personal_jira SET time=?,result=? WHERE secret=?')
  try {
    const result = transaction(() => {
      const settings = personalWebhookSettings(secret)
      const owner = settings.userId
      const mapping = personalMapping(settings)
      const allowDuplicates = mapping.allowDuplicates || req.query.allowDuplicate === '1'
      const issueId = jiraIssueIdentity(req.body)
      const previous = issueId && !allowDuplicates ? db.prepare('SELECT taskId FROM personal_jira_imports WHERE webhookId=? AND issueId=?')
        .get(settings.id, issueId) as { taskId: number | null } | undefined : undefined
      if (previous) {
        record.run(received, 'Duplicate delivery', secret)
        return { id: previous.taskId, created: false }
      }
      const task = mapPersonalTask(req.body, mapping, owner)
      const id = addTask(task.listId, task.title, task.due, task.jiraKey, task.jiraUrl)
      writeNotes(id, { plain: task.notes, html: task.notesHtml })
      if (issueId) db.prepare('INSERT INTO personal_jira_imports VALUES(?,?,?) ON CONFLICT DO NOTHING').run(settings.id, issueId, id)
      record.run(received, 'Task created', secret)
      return { id, created: true }
    })
    res.status(result.created ? 201 : 200).json(result)
  } catch (error) {
    if ((error as { status?: number }).status === 400) record.run(received, 'Payload failed field validation', secret)
    throw error
  }
})
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.path !== webhookPath.slice(4) && req.get('X-Daylist') !== '1') {
    fail(403, 'Request is missing the app header.')
  }
  next()
})
app.use('/api', express.json({ limit: '384kb' }))
const credentials = new Map<string, { count: number; until: number }>()
const cleanup = setInterval(() => {
  for (const [key, value] of credentials) if (Date.now() >= value.until) credentials.delete(key)
  db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now())
}, 60_000)
cleanup.unref()
const cookieOptions = { httpOnly: true, sameSite: 'strict' as const, secure, path: '/' }
function limitAttempts(key: string, action: string) {
  const now = Date.now()
  const previous = credentials.get(key)
  const attempts = previous && previous.until > now ? previous : { count: 0, until: now + 60_000 }
  if (attempts.count >= 10) fail(429, 'Too many ' + action + ' attempts. Try again in a minute.')
  attempts.count += 1
  credentials.set(key, attempts)
}
function saveSession(userId: number, raw: string) {
  db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(digest(raw), userId, Date.now() + ttl * 1000)
}
function sendSession(res: Response, raw: string, status = 200) {
  res.status(status).cookie('daylist', raw, { ...cookieOptions, maxAge: ttl * 1000 }).json({ ok: true })
}
function login(req: Request, res: Response) {
  const key = 'login:' + (req.ip || 'unknown')
  limitAttempts(key, 'sign-in')
  const input = req.body || {}
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase().slice(0, 201) : ''
  const password = typeof input.password === 'string' ? input.password.slice(0, 129) : ''
  const user = db.prepare('SELECT id, password FROM users WHERE email = ?').get(email) as { id: number; password: string } | undefined
  const computed = passwordHash(password, user?.password.split(':')[0] ?? '00000000000000000000000000000000')
  if (!user || !equal(computed, user.password)) fail(401, 'Email or password is incorrect.')
  credentials.delete(key)
  const raw = randomBytes(32).toString('hex')
  saveSession(user.id, raw)
  sendSession(res, raw)
}
function register(req: Request, res: Response) {
  if (demo) fail(403, 'Use the regular Daylist server to create an account.')
  limitAttempts('register:' + (req.ip || 'unknown'), 'account creation')
  const email = accountEmail(req.body?.email)
  const [name, domain] = email.split('@')
  if (signupDomains.length && !signupDomains.includes(domain)) fail(403, 'Use an email address from an approved company domain.')
  const password = typeof req.body?.password === 'string' ? req.body.password : ''
  if (!passwordRequirements.every(rule => rule.met(password))) {
    fail(400, 'Use 12 to 128 characters with an uppercase letter, a lowercase letter, a number, and a symbol.')
  }
  const raw = randomBytes(32).toString('hex')
  createUser(name.slice(0, 80), email, password, 0, raw)
  sendSession(res, raw, 201)
}
function session(req: Request) {
  const raw = req.get('cookie')?.match(/(?:^|;\s*)daylist=([0-9a-f]{64})(?:;|$)/)?.[1]
  return raw ? digest(raw) : ''
}
function current(req: Request): User {
  const demoUser = demo ? firstAdmin() : undefined
  if (demoUser) return demoUser
  const user = db.prepare(`SELECT u.id,u.name,u.email,u.admin FROM users u JOIN sessions s ON u.id=s.userId WHERE s.digest=? AND s.expires>?`).get(session(req), Date.now()) as User | undefined
  if (!user) fail(401, 'Sign in to continue.')
  return user
}
function admin(req: Request) {
  const user = current(req)
  if (!user.admin) fail(403, 'An administrator account is required.')
}
app.post('/api/login', login)
app.post('/api/register', register)
app.post('/api/logout', (req, res) => {
  db.prepare('DELETE FROM sessions WHERE digest=?').run(session(req))
  res.clearCookie('daylist', cookieOptions).json({ ok: true })
})
app.get('/api/board', (req, res) => {
  const user = current(req)
  const lists = [...workspaceLists(user.id), ...db.prepare(`SELECT l.*,m.role AS access FROM list_members m
    JOIN lists l ON l.id=m.listId WHERE m.userId=? AND m.accepted=1 ORDER BY l.name COLLATE NOCASE,l.id`).all(user.id)]
  const invitations = db.prepare(`SELECT l.id AS listId,l.name AS listName,u.name AS ownerName,m.role
    FROM list_members m JOIN lists l ON l.id=m.listId JOIN users u ON u.id=l.userId
    WHERE m.userId=? AND m.accepted=0 ORDER BY l.name COLLATE NOCASE,l.id`).all(user.id)
  const tasks = db.prepare(`SELECT ${taskColumns}, COALESCE(n.notes, '') AS notes, n.html AS notesHtml FROM tasks t JOIN lists l ON t.listId=l.id
    ${acceptedMembership} LEFT JOIN task_notes n ON n.taskId=t.id WHERE ${visibleList} ORDER BY t.id DESC`).all(user.id, user.id) as Omit<Task, 'steps'>[]
  const steps = db.prepare(`SELECT s.taskId, s.id, s.title, s.done FROM task_steps s
    JOIN tasks t ON t.id=s.taskId JOIN lists l ON l.id=t.listId ${acceptedMembership} WHERE ${visibleList} ORDER BY s.id`).all(user.id, user.id) as (Step & { taskId: number })[]
  const byTask = new Map<number, Step[]>()
  for (const { taskId, ...step } of steps) {
    const group = byTask.get(taskId)
    if (group) group.push(step)
    else byTask.set(taskId, [step])
  }
  const preferences = db.prepare('SELECT theme, completionSound, completionSoundEnabled FROM users WHERE id=?')
    .get(user.id) as { theme: string; completionSound: string; completionSoundEnabled: number }
  const theme = workspaceThemes.find(([id]) => id === preferences.theme)?.[0] ?? defaultWorkspaceTheme
  const sound = completionSounds.find(([id]) => id === preferences.completionSound)?.[0] ?? defaultCompletionSound.sound
  res.json({ user, lists, invitations, tasks: tasks.map(task => ({ ...task, steps: byTask.get(task.id) ?? [] })), demo, theme,
    completionSound: { enabled: Boolean(preferences.completionSoundEnabled), sound }
  })
})
app.post('/api/lists', (req, res) => {
  const { id: owner } = current(req)
  const name = required(req.body?.name, 'List name', 64)
  const tone = tones.includes(req.body?.tone) ? req.body.tone : 'purple'
  const emoji = listEmoji(req.body?.emoji)
  const id = Number(db.prepare(`INSERT INTO lists(id,userId,name,tone,emoji) VALUES(${nextId('lists')},?,?,?,?)`)
    .run(owner, name, tone, emoji).lastInsertRowid)
  res.status(201).json(ownedList(id, owner))
})
app.put('/api/lists/order', (req, res) => {
  const owner = current(req).id
  transaction(() => {
    const lists = reorderIds(workspaceLists(owner).map(list => list.id), req.body ?? {}, 'List')
    const update = db.prepare('UPDATE lists SET position=? WHERE id=? AND userId=?')
    lists.forEach((id, position) => update.run(position, id, owner))
  })
  res.json({ ok: true })
})
app.patch('/api/lists/:id', (req, res) => {
  const owner = current(req).id
  const list = ownedList(Number(req.params.id), owner)
  if (list.inbox) fail(400, 'Inbox is the default list.')
  const input = req.body || {}
  const name = Object.hasOwn(input, 'name') ? required(input.name, 'List name', 64) : list.name
  const tone = tones.includes(input.tone) ? input.tone : list.tone
  const emoji = Object.hasOwn(input, 'emoji') ? listEmoji(input.emoji) : list.emoji
  db.prepare('UPDATE lists SET name=?,tone=?,emoji=? WHERE id=?').run(name, tone, emoji, list.id)
  res.json(ownedList(list.id, owner))
})
app.delete('/api/lists/:id', (req, res) => {
  const owner = current(req).id
  transaction(() => {
    const list = ownedList(Number(req.params.id), owner)
    if (list.inbox) fail(400, 'Inbox is the default list.')
    const lastTask = db.prepare('SELECT max(id) AS id FROM tasks WHERE listId=?').get(list.id) as { id: number | null }
    if (lastTask.id !== null) rememberDeletedId('tasks', lastTask.id)
    rememberDeletedId('lists', list.id)
    db.prepare('DELETE FROM tasks WHERE listId=?').run(list.id)
    db.prepare('DELETE FROM lists WHERE id=?').run(list.id)
    db.prepare(`UPDATE personal_jira SET mapping=json_set(mapping,'$.listId',NULL)
      WHERE userId=? AND json_extract(mapping,'$.listId')=?`).run(owner, list.id)
    const config = db.prepare('SELECT mapping FROM config WHERE id=1').get() as { mapping: string } | undefined
    if (config) {
      const mapping = JSON.parse(config.mapping) as Mapping
      const routes = mapping.routes.filter(route => route.listId !== list.id)
      const listId = mapping.listId === list.id ? null : mapping.listId
      if (listId !== mapping.listId || routes.length !== mapping.routes.length) {
        db.prepare('UPDATE config SET mapping=? WHERE id=1').run(JSON.stringify({ ...mapping, listId, routes }))
      }
    }
  })
  res.json({ ok: true })
})
app.get('/api/lists/:id/members', (req, res) => {
  const list = ownedList(Number(req.params.id), current(req).id)
  const members = db.prepare(`SELECT m.userId,u.name,u.email,m.role,m.accepted FROM list_members m
    JOIN users u ON m.userId=u.id WHERE m.listId=? ORDER BY m.accepted DESC,u.email`).all(list.id)
  res.json({ members })
})
app.post('/api/lists/:id/members', (req, res) => {
  const owner = current(req)
  const list = ownedList(Number(req.params.id), owner.id)
  const role = sharingRole(req.body?.role)
  const email = accountEmail(req.body?.email)
  if (email === owner.email) fail(400, 'You already own this list.')
  const invitee = db.prepare('SELECT id FROM users WHERE email=?').get(email) as { id: number } | undefined
  if (!invitee) fail(404, 'No Daylist account uses that email address.')
  const result = db.prepare('INSERT INTO list_members(listId,userId,role) VALUES(?,?,?) ON CONFLICT DO NOTHING')
    .run(list.id, invitee.id, role)
  if (!result.changes) fail(409, 'This person already has access or a pending invitation.')
  res.status(201).json({ ok: true })
})
app.patch('/api/lists/:id/members/:userId', (req, res) => {
  const list = ownedList(Number(req.params.id), current(req).id)
  const role = sharingRole(req.body?.role)
  const result = db.prepare('UPDATE list_members SET role=? WHERE listId=? AND userId=?')
    .run(role, list.id, Number(req.params.userId))
  if (!result.changes) fail(404, 'Member or invitation not found.')
  res.json({ ok: true })
})
app.delete('/api/lists/:id/members/:userId', (req, res) => {
  const list = ownedList(Number(req.params.id), current(req).id)
  db.prepare('DELETE FROM list_members WHERE listId=? AND userId=?').run(list.id, Number(req.params.userId))
  res.json({ ok: true })
})
app.put('/api/lists/:id/invitation', (req, res) => {
  const user = current(req).id
  const listId = Number(req.params.id)
  const decision = req.body?.decision
  if (decision !== 'accept' && decision !== 'decline') fail(400, 'Choose Accept or Decline.')
  const result = decision === 'accept'
    ? db.prepare('UPDATE list_members SET accepted=1 WHERE listId=? AND userId=?').run(listId, user)
    : db.prepare('DELETE FROM list_members WHERE listId=? AND userId=? AND accepted=0').run(listId, user)
  if (!result.changes) fail(404, 'Invitation not found.')
  res.json({ ok: true })
})
app.post('/api/tasks', (req, res) => {
  const owner = current(req).id
  const input = req.body || {}
  const listId = editableList(Number(input.listId ?? inbox(owner)), owner).id
  const title = required(input.title, 'Task title')
  const due = dateValue(input.due)
  const jiraKey = optionalIssueKey(input.jiraKey)
  const notes = taskNotes(input)
  const steps = input.steps ?? []
  if (!Array.isArray(steps) || steps.length > 100) fail(400, 'Add up to 100 steps per new task.')
  const checkedSteps = steps.map(step => ({ title: required(step?.title, 'Step', 300), done: Number(step?.done === true) }))
  const id = transaction(() => {
    const id = addTask(listId, title, due, jiraKey)
    writeNotes(id, notes)
    const insertStep = db.prepare('INSERT INTO task_steps(taskId,title,done) VALUES(?,?,?)')
    for (const step of checkedSteps) insertStep.run(id, step.title, step.done)
    return id
  })
  res.status(201).json({ id })
})
app.put('/api/tasks/order', (req, res) => {
  const owner = current(req).id
  transaction(() => {
    const rows = db.prepare(`SELECT t.id FROM tasks t JOIN lists l ON l.id=t.listId WHERE l.userId=?
      ORDER BY t.position IS NULL, t.position, t.id`).all(owner) as { id: number }[]
    const tasks = rows.map(task => task.id)
    if (req.body?.displayedOrder === undefined) {
      reorderIds(tasks, req.body ?? {}, 'Task')
    } else {
      const displayed = req.body.displayedOrder
      if (!Array.isArray(displayed) || displayed.length < 2) fail(400, 'Send the displayed tasks in order.')
      const owned = new Set(tasks)
      const displayedSet = new Set(displayed)
      if (displayedSet.size !== displayed.length || displayed.some(id => !owned.has(id))) {
        fail(409, 'The displayed tasks have changed. Refresh and try again.')
      }
      const moved = reorderIds([...displayed], req.body, 'Task')
      let next = 0
      tasks.forEach((id, index) => {
        if (displayedSet.has(id)) tasks[index] = moved[next++]
      })
    }
    const update = db.prepare('UPDATE tasks SET position=? WHERE id=?')
    tasks.forEach((id, position) => update.run(position, id))
  })
  res.json({ ok: true })
})
app.patch('/api/tasks/:id', (req, res) => {
  const owner = current(req).id
  const task = editableTask(Number(req.params.id), owner)
  const input = req.body || {}
  const title = Object.hasOwn(input, 'title') ? required(input.title, 'Task title') : task.title
  const due = Object.hasOwn(input, 'due') ? dateValue(input.due) : task.due
  const listId = Object.hasOwn(input, 'listId') ? Number(input.listId) : task.listId
  if (listId !== task.listId) {
    if (task.listOwnerId !== owner) fail(403, 'Only the list owner can move this task to another list.')
    ownedList(listId, owner)
  }
  const done = typeof input.done === 'boolean' ? Number(input.done) : task.done
  const jiraKey = Object.hasOwn(input, 'jiraKey') ? optionalIssueKey(input.jiraKey) : task.jiraKey
  const notes = taskNotes(input)
  transaction(() => {
    db.prepare('UPDATE tasks SET title=?,due=?,listId=?,done=?,jiraKey=? WHERE id=?').run(title, due, listId, done, jiraKey, task.id)
    writeNotes(task.id, notes)
  })
  res.json({ ok: true })
})
app.delete('/api/tasks/:id', (req, res) => {
  const owner = current(req).id
  const id = Number(req.params.id)
  transaction(() => {
    const result = db.prepare('DELETE FROM tasks WHERE id=? AND listId IN (SELECT id FROM lists WHERE userId=?)').run(id, owner)
    if (!result.changes) fail(404, 'Task not found.')
    rememberDeletedId('tasks', id)
  })
  res.json({ ok: true })
})
app.post('/api/tasks/:id/steps', (req, res) => {
  const task = editableTask(Number(req.params.id), current(req).id)
  const title = required(req.body?.title, 'Step', 300)
  const id = Number(db.prepare('INSERT INTO task_steps(taskId,title) VALUES(?,?)').run(task.id, title).lastInsertRowid)
  res.status(201).json({ id, title, done: 0 })
})
app.patch('/api/tasks/:id/steps/:stepId', (req, res) => {
  const task = editableTask(Number(req.params.id), current(req).id)
  const step = db.prepare('SELECT id,title,done FROM task_steps WHERE taskId=? AND id=?')
    .get(task.id, Number(req.params.stepId)) as Step | undefined
  if (!step) fail(404, 'Step not found.')
  const input = req.body || {}
  const title = Object.hasOwn(input, 'title') ? required(input.title, 'Step', 300) : step.title
  const done = typeof input.done === 'boolean' ? Number(input.done) : step.done
  db.prepare('UPDATE task_steps SET title=?,done=? WHERE taskId=? AND id=?').run(title, done, task.id, step.id)
  res.json({ id: step.id, title, done })
})
app.delete('/api/tasks/:id/steps/:stepId', (req, res) => {
  const task = editableTask(Number(req.params.id), current(req).id)
  db.prepare('DELETE FROM task_steps WHERE taskId=? AND id=?').run(task.id, Number(req.params.stepId))
  res.json({ ok: true })
})
app.put('/api/settings/appearance', (req, res) => {
  const owner = current(req).id
  const theme = workspaceThemes.find(([id]) => id === req.body?.theme)?.[0]
  if (!theme) fail(400, 'Choose one of the available background themes.')
  db.prepare('UPDATE users SET theme=? WHERE id=?').run(theme, owner)
  res.json({ theme })
})
app.put('/api/settings/sound', (req, res) => {
  const owner = current(req).id
  const enabled = req.body?.enabled
  const sound = completionSounds.find(([id]) => id === req.body?.sound)?.[0]
  if (typeof enabled !== 'boolean' || !sound) fail(400, 'Choose an available sound and whether to play it.')
  db.prepare('UPDATE users SET completionSound=?,completionSoundEnabled=? WHERE id=?').run(sound, Number(enabled), owner)
  res.json({ enabled, sound })
})
app.get('/api/settings/jira', (req, res) => {
  res.json(personalJiraResponse(current(req).id))
})
app.post('/api/settings/jira/webhooks', (req, res) => {
  const owner = current(req).id
  const name = required(req.body?.name, 'Webhook name', 64)
  const listId = req.body?.listId == null ? null : ownedList(Number(req.body.listId), owner).id
  const mapping = { ...defaultPersonalJiraMapping, listId }
  const id = Number(db.prepare('INSERT INTO personal_jira(userId,name,secret,mapping) VALUES(?,?,?,?)')
    .run(owner, name, randomBytes(32).toString('hex'), JSON.stringify(mapping)).lastInsertRowid)
  res.status(201).json(webhookDetails(ownedWebhook(owner, id)))
})
app.post('/api/settings/jira/webhooks/:id/url', (req, res) => {
  res.json(rotateWebhook(ownedWebhook(current(req).id, Number(req.params.id))))
})
app.delete('/api/settings/jira/webhooks/:id', (req, res) => {
  const webhook = ownedWebhook(current(req).id, Number(req.params.id))
  transaction(() => {
    db.prepare(`UPDATE personal_jira SET deleted=1,name='',secret=NULL,mapping=NULL,time=NULL,result=NULL WHERE id=?`).run(webhook.id)
    db.prepare('DELETE FROM personal_jira_imports WHERE webhookId=?').run(webhook.id)
  })
  res.json({ ok: true })
})
app.put('/api/settings/jira/webhooks/:id/mapping', (req, res) => {
  const owner = current(req).id
  const webhook = ownedWebhook(owner, Number(req.params.id))
  const name = required(req.body?.name, 'Webhook name', 64)
  const mapping = checkedPersonalMapping(owner, req.body?.mapping || {})
  db.prepare('UPDATE personal_jira SET name=?,mapping=? WHERE id=?').run(name, JSON.stringify(mapping), webhook.id)
  res.json(webhookDetails(ownedWebhook(owner, webhook.id)))
})
app.post('/api/settings/jira/url', (req, res) => {
  const owner = current(req).id
  rotateWebhook(firstWebhook(owner))
  res.json(personalJiraResponse(owner))
})
app.put('/api/settings/jira/mapping', (req, res) => {
  const owner = current(req).id
  const mapping = checkedPersonalMapping(owner, req.body || {})
  db.prepare('UPDATE personal_jira SET mapping=? WHERE id=?').run(JSON.stringify(mapping), firstWebhook(owner).id)
  res.json(mapping)
})
app.post('/api/settings/jira/preview', (req, res) => {
  const owner = current(req).id
  res.json(mapPersonalTask(req.body?.payload, checkedPersonalMapping(owner, req.body?.mapping || {}), owner))
})
app.get('/api/settings', (req, res) => {
  admin(req)
  res.json({ mapping: getMapping(), tokenConfigured: token.length >= 32,
    lastDelivery: db.prepare('SELECT time, result FROM jira_delivery WHERE id=1').get() ?? null,
    users: db.prepare('SELECT ' + publicUser + ' FROM users ORDER BY name').all(),
    lists: db.prepare('SELECT * FROM lists ORDER BY inbox DESC, name').all() })
})
app.put('/api/settings/mapping', (req, res) => {
  admin(req)
  const mapping = checkedMapping(req.body || {})
  db.prepare('INSERT INTO config VALUES(1,?) ON CONFLICT(id) DO UPDATE SET mapping=excluded.mapping').run(JSON.stringify(mapping))
  res.json(mapping)
})
app.post('/api/settings/preview', (req, res) => {
  admin(req)
  res.json(mapTask(req.body?.payload, checkedMapping(req.body?.mapping || {})))
})
app.post('/api/settings/users', (req, res) => {
  admin(req)
  const input = userInput(req.body || {})
  const id = createUser(input.name, input.email, input.password)
  res.status(201).json({ id })
})
app.post(webhookPath, (req, res) => {
  if (token.length < 32) fail(503, 'The Jira webhook has not been configured.')
  if (!equal(digest(req.get('authorization') || ''), digest('Bearer ' + token))) fail(401, 'Invalid webhook credentials.')
  const recordDelivery = db.prepare('INSERT INTO jira_delivery VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET time=excluded.time,result=excluded.result')
  const received = new Date().toISOString()
  try {
    const mapping = getMapping()
    const allowDuplicate = req.query.allowDuplicate === '1'
    const issueId = allowDuplicate
      ? asString(mappingValue(req.body, mapping.idPath)).slice(0, 150) || null
      : identifyIssue(req.body, mapping)
    const result = transaction(() => {
      const previous = issueId && !allowDuplicate
        ? db.prepare('SELECT taskId FROM jira_imports WHERE issueId=?').get(issueId) as { taskId: number | null } | undefined
        : undefined
      if (previous) {
        recordDelivery.run(received, 'Duplicate delivery')
        return { id: previous.taskId, created: false }
      }
      const task = mapTask(req.body, mapping, issueId)
      const id = addTask(task.listId, task.title, task.due, task.jiraKey, task.jiraUrl)
      if (issueId) db.prepare('INSERT INTO jira_imports VALUES(?,?) ON CONFLICT DO NOTHING').run(issueId, id)
      recordDelivery.run(received, 'Task created')
      return { id, created: true }
    })
    res.status(result.created ? 201 : 200).json(result)
  } catch (error) {
    if ((error as { status?: number }).status === 400) recordDelivery.run(received, 'Payload failed field validation')
    throw error
  }
})
app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint not found.' }))
app.use(express.static(resolve('dist')))
app.use((error: Error & { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
  const status = error.status ?? 500
  if (status >= 500 && status !== 503) console.error(error)
  const message = error.type === 'entity.parse.failed' ? 'Send valid JSON.' : status === 500 ? 'Something went wrong.' : error.message
  res.status(status).json({ error: message })
})
const port = Number(values.port ?? process.env.PORT ?? 3000)
app.listen(port, typeof values.host === 'string' ? values.host : '0.0.0.0', () => console.log('Daylist listening on port ' + port))
