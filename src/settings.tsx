import { useEffect, useState } from 'react'
import { Braces, Check, Copy, ExternalLink, Palette, Play, Plug, Plus, Volume2 } from 'lucide-react'
import { completionSounds, personalJiraFields, workspaceThemes, type CompletionSound, type CompletionSoundSettings, type WorkspaceTheme, type PersonalJiraMapping, type PersonalWebhook, type List } from '../model.ts'
import { api } from './api.ts'
import { playCompletionSound } from './completion-sound.ts'

type SettingsData = { webhooks: PersonalWebhook[]; origin: string | null }
type Preview = { title: string; due: string | null; list: string; jiraKey: string | null; jiraUrl: string | null; notes: string }
const sample = { issue: { id: '10042', key: 'OPS-142', self: 'https://example.atlassian.net/rest/api/2/issue/10042',
  fields: { summary: 'Update onboarding checklist', duedate: '2026-12-04',
    description: 'Review the draft checklist and confirm which items apply to the next start date.' } } }
const jiraSettingsPath = '/settings/jira'
const listName = (list: List) => list.emoji ? list.emoji + ' ' + list.name : list.name

function ListOptions({ lists }: { lists: List[] }) {
  return <><option value="">Inbox</option>{lists.filter(list => !list.inbox).sort((a, b) => a.name.localeCompare(b.name)).map(list => <option key={list.id} value={list.id}>{listName(list)}</option>)}</>
}

function WebhookEditor({ hook, origin, lists, createList, updateHook, removeHook, refresh, report }: {
  hook: PersonalWebhook; origin: string | null; lists: List[]; createList: () => void;
  updateHook: (hook: PersonalWebhook) => void; removeHook: (id: number) => void; refresh: () => Promise<void>; report: (message: string) => void;
}) {
  const [name, setName] = useState(hook.name)
  const [mapping, setMapping] = useState(hook.mapping)
  const [payload, setPayload] = useState(JSON.stringify(sample, null, 2))
  const [preview, setPreview] = useState<Preview>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [showUrl, setShowUrl] = useState(false)
  const [action, setAction] = useState<'replace' | 'delete'>()
  const path = jiraSettingsPath + '/webhooks/' + hook.id
  const endpoint = hook.path ? (origin ?? location.origin) + hook.path : null
  const update = (change: Partial<PersonalJiraMapping>) => { setMapping({ ...mapping, ...change }); setPreview(undefined) }
  async function run(work: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await work() } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  async function createUrl() {
    await run(async () => {
      updateHook(await api<PersonalWebhook>(path + '/url', 'POST'))
      setShowUrl(false)
      setAction(undefined)
      report(endpoint ? 'New webhook URL created.' : 'Webhook URL created.')
    })
  }
  return <>
    <section className="settings-card">
      <div className="card-heading"><span className="setting-icon"><Plug size={20}/></span><div><h2>{hook.name}</h2><p>Share this URL privately with your Jira administrator.</p></div></div>
      {endpoint ? <label>Webhook URL<div className="copy-field">
          <input type={showUrl ? 'text' : 'password'} readOnly value={endpoint} onFocus={e => { if (showUrl) e.target.select() }}/>
          <button type="button" className="secondary" onClick={() => setShowUrl(open => !open)}>{showUrl ? 'Hide' : 'Show'}</button>
          <button type="button" className="secondary" aria-label="Copy webhook URL" onClick={() => void run(async () => {
            try { await navigator.clipboard.writeText(endpoint); report('Webhook URL copied.') }
            catch { setShowUrl(true); throw new Error('Copy the revealed URL from the field.') }
          })}><Copy size={16}/></button>
        </div></label>
      : <button type="button" className="primary" disabled={busy} onClick={() => void createUrl()}>Create webhook URL</button>}
      {action ? <div className="settings-actions webhook-actions">
        <p className="hint">{action === 'replace' ? 'Replacing the URL revokes the old one immediately.'
          : 'Delete this webhook? Its URL will stop accepting requests. Imported tasks stay in their lists.'}</p>
        <button type="button" className="secondary" disabled={busy} onClick={() => setAction(undefined)}>Cancel</button>
        {action === 'replace'
          ? <button type="button" className="primary" disabled={busy} onClick={() => void createUrl()}>Replace URL</button>
          : <button type="button" className="primary webhook-delete" disabled={busy} onClick={() => void run(async () => {
            await api(path, 'DELETE')
            removeHook(hook.id)
            report('Webhook deleted.')
          })}>Delete webhook</button>}
      </div> : <div className="settings-actions webhook-actions">
        {endpoint && <button type="button" className="secondary" disabled={busy} onClick={() => setAction('replace')}>Replace URL</button>}
        <button type="button" className="secondary webhook-delete" disabled={busy} onClick={() => setAction('delete')}>Delete webhook</button>
      </div>}
      <div className="route-head"><h3>Last delivery</h3><button type="button" className="secondary" disabled={busy} onClick={() => void run(refresh)}>Refresh status</button></div>
      <p className="hint" role="status">{hook.lastDelivery ? hook.lastDelivery.result + ' · ' + new Date(hook.lastDelivery.time).toLocaleString()
        : 'No delivery has been recorded for this URL.'}</p>
    </section>
    <form className="settings-card" onSubmit={e => { e.preventDefault(); void run(async () => {
      const updated = await api<PersonalWebhook>(path + '/mapping', 'PUT', { name, mapping })
      setName(updated.name)
      setMapping(updated.mapping)
      setPreview(undefined)
      updateHook(updated)
      report('Jira mapping saved.')
    }) }}>
      <div className="card-heading"><span className="setting-icon"><Braces size={20}/></span><div><h2>Field mapping</h2><p>The defaults match Jira’s standard issue data.</p></div></div>
      <div className="field-grid">
        <label>Webhook name<input value={name} onChange={event => setName(event.target.value)} maxLength={64} required/></label>
        <div>
          <div className="webhook-destination">
            <label>Destination list<select value={mapping.listId ?? ''} aria-describedby="webhook-destination-help"
              onChange={e => update({ listId: e.target.value ? Number(e.target.value) : null })}><ListOptions lists={lists}/></select></label>
            <button type="button" className="secondary" disabled={busy} onClick={createList}><Plus size={16}/>Create list</button>
          </div>
          <p className="hint" id="webhook-destination-help">Select where new tasks from this webhook go.</p>
        </div>
        {personalJiraFields.map(([key, label]) => <label key={key}>{label}<input value={mapping[key]} required={key === 'titlePath'} onChange={e => update({ [key]: e.target.value })} placeholder="issue.fields.customfield_12345" list={key === 'notesPath' ? 'jira-notes-fields' : undefined}/></label>)}
        <datalist id="jira-notes-fields"><option value="issue.fields.description">Issue description</option>
          <option value="issue.renderedFields.description">Rendered description (HTML)</option><option value="issue.url">Issue link</option></datalist>
      </div>
      <label className="inline-check"><input type="checkbox" checked={mapping.prefix} onChange={e => update({ prefix: e.target.checked })}/>Prefix the task title with the issue key</label>
      <label className="inline-check"><input type="checkbox" checked={mapping.allowDuplicates}
        onChange={e => update({ allowDuplicates: e.target.checked })}/>Allow duplicate issues</label>
      <p className="hint">Create a new task each time Jira sends an issue to this webhook.</p>
      <details className="sample-payload">
        <summary>Sample webhook payload</summary>
        <label className="payload-label"><textarea aria-label="Sample webhook payload" spellCheck={false} rows={10} value={payload} onChange={e => { setPayload(e.target.value); setPreview(undefined) }}/></label>
      </details>
      {preview && <div className="mapping-result" role="status"><Check size={19}/><div>
        <strong>{preview.title}</strong>
        <div>{[preview.list, preview.due || 'No due date', preview.jiraKey].filter(Boolean).join(' · ')}</div>
        {preview.jiraUrl && <a className="jira-link" href={preview.jiraUrl} target="_blank" rel="noreferrer"><ExternalLink size={14}/>Open Jira issue</a>}
        {preview.notes && <div className="mapping-notes">{preview.notes}</div>}
      </div></div>}
      <div className="settings-actions"><button type="button" className="secondary" disabled={busy} onClick={() => void run(async () => {
        setPreview(undefined)
        let body
        try { body = JSON.parse(payload) } catch { throw new Error('The sample payload must be valid JSON.') }
        setPreview(await api<Preview>(jiraSettingsPath + '/preview', 'POST', { mapping, payload: body }))
      })}>Test mapping</button><button className="primary" disabled={busy}>Save mapping</button></div>
    </form>
    {error && <p className="notice error" role="alert">{error}</p>}
  </>
}

function SoundSettings({ preferences, save, report }: {
  preferences: CompletionSoundSettings; save: (settings: CompletionSoundSettings) => Promise<void>;
  report: (message: string, error?: boolean) => void
}) {
  const [saving, setSaving] = useState(false)
  const [iconPresses, setIconPresses] = useState(0)
  const showSpaceMarch = iconPresses >= 5 || preferences.sound === 'space-march'

  async function update(next: CompletionSoundSettings) {
    if (saving) return
    setSaving(true)
    try { await save(next) }
    catch (error) { report((error as Error).message, true) }
    finally { setSaving(false) }
  }

  return <section className="settings-card">
    <div className="card-heading">
      <button type="button" className="setting-icon sound-icon" aria-label="Sound icon" onClick={() => {
        if (showSpaceMarch) return
        setIconPresses(iconPresses + 1)
        if (iconPresses === 4) report('Space March unlocked.')
      }}><Volume2 size={20}/></button>
      <div><h2>Sound</h2><p>Play a sound when you complete a task.</p></div>
    </div>
    <label className="inline-check"><input type="checkbox" checked={preferences.enabled} disabled={saving}
      onChange={event => void update({ ...preferences, enabled: event.target.checked })}/>Play completion sound</label>
    {preferences.enabled && <div className="sound-options">
      <label>Completion sound<select value={preferences.sound} disabled={saving}
        onChange={event => void update({ ...preferences, sound: event.target.value as CompletionSound })}>
        {completionSounds.filter(([id]) => id !== 'space-march' || showSpaceMarch).map(([id, name]) =>
          <option key={id} value={id}>{name}</option>)}
      </select></label>
      <button type="button" className="secondary" disabled={saving} onClick={() => playCompletionSound(preferences.sound)}><Play size={15}/>Preview</button>
    </div>}
  </section>
}

export function Settings({ theme, setTheme, completionSound, setCompletionSound, lists, createList, report }: {
  theme: WorkspaceTheme; setTheme: (theme: WorkspaceTheme) => Promise<void>;
  completionSound: CompletionSoundSettings; setCompletionSound: (settings: CompletionSoundSettings) => Promise<void>; lists: List[]; createList: () => void; report: (message: string, error?: boolean) => void
}) {
  const [saving, setSaving] = useState(false)
  async function chooseTheme(value: WorkspaceTheme) {
    if (saving || value === theme) return
    setSaving(true)
    try { await setTheme(value); report('Background theme saved.') }
    catch (error) { report((error as Error).message, true) }
    finally { setSaving(false) }
  }
  return <div className="settings">
    <header className="page-heading"><div><h1>Settings</h1><p>Customize your workspace and Jira webhooks.</p></div></header>
    <section className="settings-card">
      <div className="card-heading"><span className="setting-icon"><Palette size={20}/></span><div><h2>Appearance</h2><p>Choose your background theme.</p></div></div>
      <div className="theme-grid" role="group" aria-label="Background theme">
        {workspaceThemes.map(([id, label]) => <button key={id} type="button" className="theme-choice" aria-pressed={id === theme}
          data-workspace-theme={id} disabled={saving} onClick={() => void chooseTheme(id)}>
          <span className="theme-swatch" aria-hidden="true"/>
          <span>{label}</span>
          {id === theme && <Check size={14} className="theme-check" aria-hidden="true"/>}
        </button>)}
      </div>
    </section>
    <SoundSettings preferences={completionSound} save={setCompletionSound} report={report}/>
    <JiraSettings lists={lists} createList={createList} report={report}/>
  </div>
}

function JiraSettings({ lists, createList, report }: { lists: List[]; createList: () => void; report: (message: string) => void }) {
  const [data, setData] = useState<SettingsData>()
  const [selectedId, setSelectedId] = useState<number>()
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function refresh() { setData(await api<SettingsData>(jiraSettingsPath)) }
  useEffect(() => { void refresh().catch(err => setError(err.message)) }, [])
  if (!data) return <p role="status">{error || 'Loading settings…'}</p>
  const hook = data.webhooks.find(item => item.id === selectedId) ?? data.webhooks[0]
  async function run(work: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await work() } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  function updateHook(hook: PersonalWebhook) {
    setData(current => current && {
      ...current, webhooks: current.webhooks.some(item => item.id === hook.id)
        ? current.webhooks.map(item => item.id === hook.id ? hook : item)
        : [...current.webhooks, hook]
    })
  }
  function removeHook(id: number) {
    setData(current => current && { ...current, webhooks: current.webhooks.filter(item => item.id !== id) })
    setSelectedId(current => current === id ? undefined : current)
  }
  return <>
    <section className="settings-card">
      <div className="route-head webhook-heading"><h2>Personal Jira webhooks</h2>
        {!adding && <button type="button" className="secondary" onClick={() => setAdding(true)}><Plus size={16}/>Add webhook</button>}
      </div>
      {data.webhooks.length > 0 && <label className="webhook-picker">Webhook<select value={hook?.id} onChange={e => setSelectedId(Number(e.target.value))}>
        {data.webhooks.map(item => <option key={item.id} value={item.id}>{item.name} · {lists.find(list => list.id === item.mapping.listId)?.name ?? 'Inbox'}</option>)}
      </select></label>}
      {!data.webhooks.length && !adding && <p className="hint">Create a webhook for each Jira flow and choose where its tasks go.</p>}
      {adding && <form onSubmit={event => {
        event.preventDefault()
        const fields = new FormData(event.currentTarget)
        void run(async () => {
          const created = await api<PersonalWebhook>(jiraSettingsPath + '/webhooks', 'POST', {
            name: fields.get('name'), listId: fields.get('listId') ? Number(fields.get('listId')) : null
          })
          updateHook(created)
          setSelectedId(created.id)
          setAdding(false)
          report('Webhook created.')
        })
      }}>
        <div className="field-grid"><label>New webhook name<input name="name" autoFocus placeholder="e.g. Jira follow-ups" maxLength={64} required/></label>
          <label>New webhook destination<select name="listId"><ListOptions lists={lists}/></select></label></div>
        <div className="settings-actions"><button type="button" className="secondary" onClick={() => setAdding(false)}>Cancel</button><button className="primary" disabled={busy}>Create webhook</button></div>
      </form>}
    </section>
    {hook && <WebhookEditor key={hook.id} hook={hook} origin={data.origin} lists={lists} createList={createList} updateHook={updateHook} removeHook={removeHook} refresh={refresh} report={report}/>}
    {error && <p className="notice error" role="alert">{error}</p>}
  </>
}
