import { lazy, Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowDownUp, CalendarDays, CalendarRange, Check, CheckCheck, ChevronDown, CircleAlert, CircleCheck, ClipboardList, ExternalLink, Layers3, ListTodo, Menu, Pencil, Plus, Search, Settings as SettingsIcon, Share2, Sparkles, Sun, Trash2, X } from 'lucide-react'
import { defaultCompletionSound, defaultWorkspaceTheme, localDate, passwordRequirements, tones, type Board, type List, type OrderMove, type Task, type Tone } from '../model.ts'
import { api, ApiError } from './api.ts'
import { AccountMenu } from './account-menu.tsx'
import { playCompletionSound, prepareCompletionSound, stopCompletionSound } from './completion-sound.ts'
import { Dialog } from './dialog.tsx'
import { DueDatePicker } from './due-date-picker.tsx'
import { ListNavigation } from './list-navigation.tsx'
import { InvitationsDialog, ShareListDialog } from './list-sharing.tsx'
import { ReorderHandle, useReorder } from './reorder.tsx'
import { Settings } from './settings.tsx'
import './style.css'

const TaskEditor = lazy(() => import('./task-editor.tsx'))

type View = 'all' | 'today' | 'upcoming' | 'overdue' | 'settings' | number
type DeleteTarget = { kind: 'task' | 'list'; id: number; name: string }
const dateLong = new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric' })
const listEmojis = [
  ['📋', 'Clipboard'], ['💼', 'Briefcase'], ['🏠', 'Home'], ['⭐', 'Star'], ['🎯', 'Target'], ['📌', 'Pin'],
  ['💡', 'Light bulb'], ['📚', 'Books'], ['🛠️', 'Tools'], ['🚀', 'Rocket'], ['🛒', 'Shopping cart'], ['🗓️', 'Calendar'],
  ['✅', 'Check mark'], ['📝', 'Memo'], ['📁', 'Folder'], ['📊', 'Chart'], ['📈', 'Trend'], ['🔖', 'Bookmark'],
  ['💻', 'Laptop'], ['⚙️', 'Gear'], ['🧪', 'Test tube'], ['🐛', 'Bug'], ['🔍', 'Magnifying glass'], ['🔒', 'Lock'],
  ['💬', 'Speech bubble'], ['📞', 'Phone'], ['📧', 'Email'], ['🤝', 'Handshake'], ['👥', 'People'], ['🎨', 'Palette'],
  ['✈️', 'Airplane'], ['🧳', 'Luggage'], ['🌱', 'Seedling'], ['🏃', 'Runner'], ['🎵', 'Music'], ['❤️', 'Heart']
]
const dateShort = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const desktop = (window as Window & { chrome?: { webview?: { postMessage: (message: string) => void } } }).chrome?.webview
const formatDate = (day: string) => dateShort.format(new Date(day + 'T00:00:00Z'))
const nav = [
  { id: 'all', name: 'All tasks', icon: Layers3 }, { id: 'today', name: 'Due today', icon: Sun },
  { id: 'upcoming', name: 'Upcoming', icon: CalendarRange }, { id: 'overdue', name: 'Overdue', icon: CircleAlert }
] as const

function Brand() {
  return <div className="brand"><span className="brand-icon"><ListTodo size={23} strokeWidth={2.5}/></span>Daylist</div>
}

function CalendarArt() {
  return <div className="art" aria-hidden="true">
    <div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="orbit orbit-three"/>
    <div className="art-calendar"><div className="calendar-rings"/><div className="calendar-sheet">
      {Array.from({ length: 12 }, (_, i) => <i key={i} className={i === 6 ? 'checked-cell' : ''}>{i === 6 && <Check size={16} strokeWidth={3}/>}</i>)}
    </div></div>
    <span className="art-check"><Check size={27} strokeWidth={3}/></span>
    <Sparkles className="art-sparkle first" size={27} strokeWidth={1.5}/>
    <Sparkles className="art-sparkle second" size={17} strokeWidth={1.5}/>
  </div>
}

function Login({ refresh }: { refresh: () => Promise<unknown> }) {
  const [signup, setSignup] = useState(false)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const fields = new FormData(event.currentTarget)
    const submittedPassword = String(fields.get('password') ?? '')
    if (signup && !passwordRequirements.every(rule => rule.met(submittedPassword))) {
      setError('Choose a password that meets all the requirements below.')
      return
    }
    if (signup && fields.get('confirmPassword') !== submittedPassword) {
      setError('The passwords do not match.')
      return
    }
    setError('')
    setBusy(true)
    try {
      await api(signup ? '/register' : '/login', 'POST', { email: fields.get('email'), password: submittedPassword })
      await refresh()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return <main className="login-view"><form className="login-card" onSubmit={submit}>
    <Brand/><h1>{signup ? 'Create your account' : 'Sign in'}</h1>
    <p>{signup ? 'Use your work email and choose a password.' : 'Open your Daylist workspace.'}</p>
    <label>Email<input name="email" type="email" autoComplete="username" maxLength={200} required autoFocus/></label>
    <label>Password<input name="password" type="password" value={password}
      onChange={event => setPassword(event.target.value)} autoComplete={signup ? 'new-password' : 'current-password'}
      maxLength={128} required aria-describedby={signup ? 'password-requirements' : undefined}/></label>
    {signup && <>
      <ul className="password-requirements" id="password-requirements" aria-label="Password requirements">
        {passwordRequirements.map(rule => <li key={rule.label} className={rule.met(password) ? 'requirement-met' : undefined}>
          <span aria-hidden="true">{rule.met(password) ? <Check size={13}/> : '○'}</span>{rule.label}
        </li>)}
      </ul>
      <label>Confirm password<input name="confirmPassword" type="password" autoComplete="new-password" maxLength={128} required/></label>
    </>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="primary" disabled={busy}>
      {signup ? (busy ? 'Creating account…' : 'Create account') : (busy ? 'Signing in…' : 'Sign in')}
    </button>
    <p className="login-help">{signup ? 'Already have an account?' : 'New to Daylist?'}{' '}
      <button type="button" className="login-switch" disabled={busy} onClick={() => {
        setSignup(!signup)
        setPassword('')
        setError('')
      }}>{signup ? 'Sign in' : 'Create an account'}</button>
    </p>
  </form></main>
}

function ListEditor({ list, close, save }: { list?: List; close: () => void; save: (name: string, tone: Tone, emoji: string) => Promise<void> }) {
  const [tone, setTone] = useState<Tone>(list?.tone ?? 'purple')
  const [emoji, setEmoji] = useState(list?.emoji ?? '')
  const [appearance, setAppearance] = useState<'color' | 'emoji'>(list?.emoji ? 'emoji' : 'color')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return <Dialog title={list ? 'Edit list' : 'New list'} close={close}>
    <form onSubmit={async e => {
      e.preventDefault()
      const name = String(new FormData(e.currentTarget).get('name') || '')
      setBusy(true)
      try { await save(name, tone, appearance === 'emoji' ? emoji.trim() : ''); close() } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
    }}>
      <label>List name<input name="name" autoFocus defaultValue={list?.name} placeholder="e.g. Project planning" maxLength={64} required/></label>
      <fieldset className="swatches">
        <legend>List appearance</legend>
        <div className="list-appearance">
          <label><input type="radio" name="listAppearance" checked={appearance === 'color'} onChange={() => setAppearance('color')}/>Color</label>
          <label><input type="radio" name="listAppearance" checked={appearance === 'emoji'} onChange={() => setAppearance('emoji')}/>Emoji</label>
        </div>
      </fieldset>
      {appearance === 'color' ? <fieldset className="swatches"><legend>Dot color</legend>
        {tones.map(value => <button type="button" className={'swatch ' + value} aria-label={value} aria-pressed={tone === value} key={value} onClick={() => setTone(value)}>{tone === value && <Check size={16}/>}</button>)}
      </fieldset> : <>
        <div className="emoji-options" role="group" aria-label="Emoji options">
          {listEmojis.map(([value, name]) => <button key={value} type="button" className="emoji-choice" aria-label={name} title={name} aria-pressed={emoji === value} onClick={() => setEmoji(value)}>{value}</button>)}
        </div>
        <label className="custom-emoji">Selected emoji<input value={emoji} maxLength={32} placeholder="Choose above or paste an emoji" aria-describedby="emoji-input-help"
          required onChange={event => setEmoji(event.target.value)}/></label>
        <p className="hint" id="emoji-input-help">Pick an emoji above, or copy and paste an emoji into this field.</p>
      </>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="secondary" onClick={close}>Cancel</button><button className="primary" disabled={busy}>{list ? 'Save list' : 'Create list'}</button></div>
    </form>
  </Dialog>
}

function TaskRows({ tasks, groups, flat = false, manual, canReorder, move, transfer, row }: {
  tasks: Task[]
  groups?: { name: string; items: Task[] }[]
  flat?: boolean
  manual: boolean
  canReorder: (task: Task) => boolean
  move: (change: OrderMove, displayedOrder?: number[]) => Promise<void>
  transfer?: NonNullable<Parameters<typeof useReorder>[2]>
  row: (task: Task, reorder: ReturnType<typeof useReorder>) => ReactNode
}) {
  const ids = tasks.filter(canReorder).map(task => task.id)
  const reorder = useReorder(ids, change => move(change, manual ? undefined : ids), transfer)
  if (groups) return <div {...reorder.container}>
    {groups.map(group => <section className="task-group" key={group.name}>
      <h2>{group.name}<span>{group.items.length}</span></h2>
      <ul className="task-list">{group.items.map(task => row(task, reorder))}</ul>
    </section>)}
  </div>
  return <ul className={'task-list' + (flat ? ' flat' : '')} {...reorder.container}>
    {tasks.map(task => row(task, reorder))}
  </ul>
}

function DeleteConfirmation({ target, close, remove }: {
  target: DeleteTarget; close: () => void; remove: () => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const list = target.kind === 'list'
  const title = list ? 'Delete list' : 'Delete task'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try { await remove() }
    catch (failure) { setError((failure as Error).message) }
    finally { setBusy(false) }
  }

  return <Dialog title={title} close={() => { if (!busy) close() }}>
    <form onSubmit={submit}>
      <p className="sharing-description">Permanently delete <strong>{target.name}</strong>{list ? ' and all its tasks for everyone with access?' : '?'}</p>
      {list && <p className="sharing-description">Jira webhooks that point to this list will use their default routing.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="secondary" autoFocus disabled={busy} onClick={close}>Cancel</button>
        <button type="submit" className="primary danger-primary" disabled={busy}>{busy ? 'Deleting…' : title}</button>
      </div>
    </form>
  </Dialog>
}

function App() {
  const [board, setBoard] = useState<Board | null>()
  const [loadError, setLoadError] = useState('')
  const [view, setView] = useState<View>('all')
  const [today, setToday] = useState(() => localDate())
  const [filter, setFilter] = useState('open')
  const [sort, setSort] = useState('due')
  const [text, setText] = useState('')
  const [due, setDue] = useState('')
  const [search, setSearch] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [listEditor, setListEditor] = useState<List | 'new'>()
  const [sharingListId, setSharingListId] = useState<number>()
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>()
  const [invitationsOpen, setInvitationsOpen] = useState(false)
  const [taskEditor, setTaskEditor] = useState<number | 'new'>()
  const taskTrigger = useRef<{ id: number | 'new'; button: HTMLButtonElement } | undefined>(undefined)
  const [notice, setNotice] = useState<{ text: string; error: boolean }>()
  const [busy, setBusy] = useState(false)
  const [sidebar, setSidebar] = useState(false)
  const [taskDestination, setTaskDestination] = useState<number>()
  const [pending, setPending] = useState<number[]>([])
  const quick = useRef<HTMLInputElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)

  const completionSound = board ? board.completionSound ?? defaultCompletionSound : undefined
  useEffect(() => {
    if (completionSound?.enabled) prepareCompletionSound(completionSound.sound)
    else stopCompletionSound()
  }, [completionSound?.enabled, completionSound?.sound])

  const todayCount = board?.tasks.filter(task => !task.done && task.due === today).length ?? 0
  useEffect(() => {
    if (desktop) {
      desktop.postMessage('daylist:due-today:' + todayCount)
    } else if (todayCount && navigator.setAppBadge) {
      void navigator.setAppBadge(todayCount).catch(() => {})
    } else if (navigator.clearAppBadge) {
      void navigator.clearAppBadge().catch(() => {})
    }
  }, [todayCount])

  const boardRequest = useRef(0)
  async function refresh() {
    const request = ++boardRequest.current
    try {
      const result = await api<Board>('/board')
      if (request === boardRequest.current) {
        setBoard(result)
        setLoadError('')
      }
    } catch (err) {
      if (request !== boardRequest.current) return
      if (err instanceof ApiError && err.status === 401) setBoard(null)
      else throw err
    }
  }
  useEffect(() => {
    void refresh().catch(err => setLoadError(err.message))
    const update = () => {
      setToday(localDate())
      if (desktop || !document.hidden) void refresh().catch(() => {})
    }
    const timer = window.setInterval(update, 20_000)
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearchOpen(true) }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])
  useEffect(() => { if (searchOpen) searchInput.current?.focus() }, [searchOpen])
  useEffect(() => {
    if (!board || typeof view !== 'number' || board.lists.some(list => list.id === view)) return
    taskTrigger.current = undefined
    setTaskEditor(undefined)
    setText('')
    setDue('')
    setView('all')
  }, [board, view])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(undefined), 4500)
    return () => window.clearTimeout(timer)
  }, [notice])

  const report = (message: string, error = false) => setNotice({ text: message, error })
  if (board === undefined) return <main className="login-view"><div className="login-card"><Brand/><p role="status">{loadError || 'Loading your workspace…'}</p>{loadError && <button className="secondary" onClick={() => void refresh().catch(err => setLoadError(err.message))}>Try again</button>}</div></main>
  if (!board) return <Login refresh={refresh}/>
  const { tasks, lists, user, demo, invitations = [] } = board
  const ownLists = lists.filter(list => !list.access)
  const sharedLists = lists.filter(list => list.access)
  const inbox = ownLists.find(list => list.inbox)!
  const sharingList = ownLists.find(list => list.id === sharingListId)
  const selected = lists.find(list => list.id === view)
  const editingTask = tasks.find(task => task.id === taskEditor)
  const editingList = lists.find(list => list.id === editingTask?.listId)
  const viewOnly = selected?.access === 'viewer'
  const quickDue = due || (view === 'today' ? today : '')
  const draftTask = taskEditor === 'new' && !viewOnly ? {
    title: text, listId: selected?.id ?? inbox.id, due: quickDue || null
  } : undefined
  const open = tasks.filter(task => !task.done)
  const counts = {
    all: open.length,
    today: todayCount,
    upcoming: open.filter(task => !!task.due && task.due >= today).length,
    overdue: open.filter(task => !!task.due && task.due < today).length
  }
  const title = selected?.name ?? nav.find(item => item.id === view)?.name ?? 'All tasks'
  const query = search.trim().toLowerCase()
  const matching = tasks.filter(task => {
    if (query) return [task.title, task.jiraKey, lists.find(list => list.id === task.listId)?.name].some(value => value?.toLowerCase().includes(query))
    if (selected) return task.listId === selected.id
    if (view === 'today') return task.due === today
    if (view === 'upcoming') return task.due && task.due >= today
    if (view === 'overdue') return task.due && task.due < today
    return true
  })
  const shown = matching.filter(task => filter === 'all' || Boolean(task.done) === (filter === 'completed')).sort((a, b) => {
    if (sort === 'manual') return (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER) || a.id - b.id
    if (sort === 'newest') return b.id - a.id
    if (sort === 'title') return a.title.localeCompare(b.title) || b.id - a.id
    return (a.due ?? '9999-99-99').localeCompare(b.due ?? '9999-99-99') || a.id - b.id
  })
  function closeTask(id: number | 'new') {
    const trigger = taskTrigger.current
    if (trigger?.id !== id) return
    taskTrigger.current = undefined
    setTaskEditor(undefined)
    requestAnimationFrame(() => {
      if (!taskTrigger.current && trigger.button.isConnected) trigger.button.focus({ preventScroll: true })
    })
  }
  function navigate(next: View) {
    taskTrigger.current = undefined
    setTaskEditor(undefined)
    setTaskDestination(undefined)
    setView(next); setSearch(''); setSearchOpen(false); setFilter('open'); setDue(''); setSidebar(false)
  }
  async function signOut() {
    try {
      await api('/logout', 'POST')
      boardRequest.current++
      navigate('all')
      setListEditor(undefined)
      setSharingListId(undefined)
      setDeleteTarget(undefined)
      setInvitationsOpen(false)
      setText('')
      setSort('due')
      setNotice(undefined)
      setBoard(null)
    } catch (err) {
      report((err as Error).message, true)
    }
  }
  async function saveOrder(kind: 'lists' | 'tasks', change: OrderMove, displayedOrder?: number[]) {
    try {
      await api('/' + kind + '/order', 'PUT', { ...change, displayedOrder })
      await refresh()
      if (kind === 'tasks') setSort('manual')
      report(kind === 'lists' ? 'List order saved.' : 'Task order saved.')
    } catch (error) { report((error as Error).message, true) }
  }
  function confirmDeleteList(list: List) {
    setDeleteTarget({ kind: 'list', id: list.id, name: list.name })
  }
  async function deleteItem(target: DeleteTarget) {
    await api('/' + target.kind + 's/' + target.id, 'DELETE')
    setDeleteTarget(undefined)
    if (target.kind === 'task' && taskEditor === target.id) closeTask(target.id)
    if (target.kind === 'list' && view === target.id) {
      navigate('all')
      setText('')
    }
    try {
      await refresh()
      report(target.kind === 'task' ? 'Task deleted.' : 'List deleted.')
    } catch (error) { report((error as Error).message, true) }
  }
  async function add(e: FormEvent) {
    e.preventDefault()
    if (busy || viewOnly || !text.trim()) return
    setBusy(true)
    try {
      await api('/tasks', 'POST', { title: text, due: quickDue || null, listId: selected?.id ?? inbox.id })
      setText(''); setDue(''); setFilter('open')
      await refresh()
      report('Task added.')
    } catch (err) { report((err as Error).message, true) }
    finally { setBusy(false); quick.current?.focus() }
  }
  async function toggle(task: Task) {
    setPending(current => [...current, task.id])
    try {
      await api('/tasks/' + task.id, 'PATCH', { done: !task.done })
      if (!task.done && completionSound?.enabled) playCompletionSound(completionSound.sound)
      await refresh()
      report(task.done ? 'Task reopened.' : 'Task completed.')
    } catch (err) { report((err as Error).message, true) }
    finally { setPending(current => current.filter(id => id !== task.id)) }
  }
  function taskRow(task: Task, reorder: ReturnType<typeof useReorder>) {
    const list = lists.find(item => item.id === task.listId)!
    const dueToday = today === task.due
    const overdue = !!task.due && task.due < today && !task.done
    const active = editingTask?.id === task.id
    return <li className={'task-row' + (task.done ? ' done' : '') + (active ? ' task-selected' : '')} key={task.id} {...reorder.row(task.id)}
      onPointerDown={event => reorder.rowPointerDown(task.id, event)}>
      <button className="complete" aria-label={(task.done ? 'Reopen ' : 'Complete ') + task.title} disabled={list.access === 'viewer' || pending.includes(task.id)} onClick={() => void toggle(task)}>{task.done ? <Check size={14} strokeWidth={3}/> : null}</button>
      <button className="task-title" aria-expanded={active} aria-controls={active ? 'task-details' : undefined} onClick={event => {
        taskTrigger.current = { id: task.id, button: event.currentTarget }
        setTaskEditor(task.id)
      }}>
        <span className="task-name">{task.title}</span>
        {task.steps.length > 0 && <span className="step-progress">{task.steps.filter(step => step.done).length} of {task.steps.length} steps</span>}
      </button>
      <span className="task-meta">
        {task.jiraKey && (task.jiraUrl
          ? <a className="jira-tag" href={task.jiraUrl} target="_blank" rel="noreferrer">{task.jiraKey}<ExternalLink size={11}/></a>
          : <span className="jira-tag">{task.jiraKey}</span>)}
        <span className={'list-tag ' + (list.emoji ? 'emoji-list-tag' : list.tone)}>{list.emoji ? <span aria-hidden="true">{list.emoji}</span> : <i/>}{list.name}</span>
        <span className={'date-tag' + (dueToday ? ' today' : '') + (overdue ? ' late' : '')}>{task.due && <><CalendarDays size={15}/>{dueToday ? 'Today' : formatDate(task.due)}</>}</span>
      </span>
      {reorder.canDrag(task.id) && <ReorderHandle name={task.title} className="task-grip" {...reorder.handle(task.id)}/>}
    </li>
  }
  const canReorderTask = (task: Task) => ownLists.some(list => list.id === task.listId)
  const moveTask = (change: OrderMove, displayedOrder?: number[]) => saveOrder('tasks', change, displayedOrder)
  const transferTask = ownLists.length > 1 ? {
    sourceList: (id: number) => tasks.find(task => task.id === id)?.listId,
    highlight: setTaskDestination,
    move: async (id: number, listId: number) => {
      try {
        await api('/tasks/' + id, 'PATCH', { listId })
        if (taskEditor === id) closeTask(id)
        await refresh()
        const destination = ownLists.find(list => list.id === listId)
        report(destination ? 'Task moved to ' + destination.name + '.' : 'Task moved.')
      } catch (error) { report((error as Error).message, true) }
    }
  } : undefined
  const dueGroups = [
    { name: 'Overdue', items: shown.filter(task => task.due && task.due < today) },
    { name: 'Due today', items: shown.filter(task => task.due === today) },
    { name: 'Upcoming', items: shown.filter(task => task.due && task.due > today) },
    { name: 'No due date', items: shown.filter(task => !task.due) }
  ].filter(group => group.items.length)
  const calendarDays = Array.from({ length: 8 }, (_, offset) => {
    const date = new Date(today + 'T12:00:00')
    date.setDate(date.getDate() + offset)
    return { day: localDate(date), name: ['Today', 'Tomorrow'][offset] ?? dateLong.format(date) }
  })
  const upcoming = view === 'upcoming' && !query
  const groups = upcoming ? [
    ...calendarDays.map(({ day, name }) => ({ name, items: shown.filter(task => task.due === day) })),
    { name: 'Later', items: shown.filter(task => task.due && task.due > calendarDays.at(-1)!.day) }
  ].filter(group => group.items.length) : dueGroups
  const grouped = upcoming || (sort === 'due' && !query && (view === 'all' || Boolean(selected)))
  const initials = user.name.split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase()).join('')
  return <div className="shell" data-workspace-theme={board.theme ?? defaultWorkspaceTheme}>
    {sidebar && <button className="mobile-overlay" aria-label="Close navigation" onClick={() => setSidebar(false)}/>}
    <aside className={'sidebar' + (sidebar ? ' expanded' : '')}>
      <Brand/>
      <div className="sidebar-content">
        <div className="nav-label">Workspace</div>
        <nav aria-label="Workspace" className="nav-list">{nav.map(({ id, name, icon: Icon }) => <button className={'nav-item' + (view === id && !query ? ' active' : '')} aria-current={view === id && !query ? 'page' : undefined} key={id} onClick={() => navigate(id)}><Icon size={19}/><span>{name}</span><span className="nav-count">{counts[id]}</span></button>)}</nav>
        <div className="nav-label lists-label">My lists<button className="icon-button" aria-label="Create list" title="Create list" onClick={() => setListEditor('new')}><Plus size={18}/></button></div>
        <ListNavigation lists={ownLists} openTasks={open} active={query ? undefined : selected?.id} select={navigate}
          move={change => saveOrder('lists', change)} share={list => setSharingListId(list.id)} remove={confirmDeleteList}
          taskDestination={taskDestination}/>
        {sharedLists.length > 0 && <>
          <div className="nav-label lists-label">Shared with me</div>
          <ListNavigation lists={sharedLists} openTasks={open} active={query ? undefined : selected?.id} select={navigate}/>
        </>}
        {invitations.length > 0 && <button type="button" className="nav-item invitation-button" onClick={() => setInvitationsOpen(true)}>
          <Share2 size={18}/><span>List invitations</span><span className="nav-count">{invitations.length}</span>
        </button>}
      </div>
      <div className="sidebar-bottom">
        <button className={'nav-item' + (view === 'settings' ? ' active' : '')} onClick={() => navigate('settings')} aria-current={view === 'settings' ? 'page' : undefined}><SettingsIcon size={19}/><span>Settings</span></button>
        <div className="account"><span className="avatar">{initials}</span><div><strong>{user.name}</strong><small>{demo ? 'Demo workspace' : 'Personal workspace'}</small></div></div>
      </div>
    </aside>
    <div className="workspace">
      <header className="topbar"><div className="breadcrumb"><button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setSidebar(true)}><Menu size={22}/></button><span>{selected && !query ? (selected.access ? 'Shared with me' : 'My lists') : 'Workspace'}</span><span className="breadcrumb-separator">/</span><strong>{view === 'settings' ? 'Settings' : query ? 'Search' : title}</strong></div>
        <div className="topbar-actions">
          {searchOpen ? <div className="search-control"><Search size={17}/><input ref={searchInput} placeholder="Search tasks…" aria-label="Search tasks" value={search} onChange={e => { if (view === 'settings') setView('all'); setSearch(e.target.value); setFilter('all') }} onKeyDown={e => { if (e.key === 'Escape') { setSearchOpen(false); setSearch(''); setFilter('open') } }}/><button className="icon-button" aria-label="Close search" onClick={() => { setSearchOpen(false); setSearch(''); setFilter('open') }}><X size={17}/></button></div>
            : <button className="search-trigger" onClick={() => setSearchOpen(true)}><Search size={17}/><span>Search tasks</span><kbd>Ctrl K</kbd></button>}
          <AccountMenu key={user.id} user={user} initials={initials} demo={demo} signOut={signOut}/>
        </div>
      </header>
      <div className={'workspace-body' + (editingTask || draftTask ? ' with-task-details' : '')}>
        <main className="content">
          {view === 'settings' ? <Settings theme={board.theme ?? defaultWorkspaceTheme} lists={ownLists} createList={() => setListEditor('new')} report={report}
            completionSound={completionSound ?? defaultCompletionSound}
            setCompletionSound={async settings => {
              await api('/settings/sound', 'PUT', settings)
              await refresh()
            }}
            setTheme={async theme => {
              await api('/settings/appearance', 'PUT', { theme })
              await refresh()
            }}/> : <>
            {view === 'all' && !query ? <section className="hero">
              <div className="hero-copy"><div className="hero-date"><CalendarDays size={17}/>{dateLong.format(new Date(today + 'T12:00:00'))}</div>
                <h1>All tasks</h1><p>Keep track of what’s on your plate.</p>
                <div className="hero-stats"><button onClick={() => navigate('today')}><Sun size={17}/><b>{counts.today}</b> due today</button><button onClick={() => navigate('upcoming')}><CalendarRange size={16}/><b>{counts.upcoming}</b> upcoming</button></div>
              </div><CalendarArt/>
            </section> : <header className="page-heading"><div><h1>{query ? 'Search results' : title}</h1><p>{query ? 'Tasks matching “' + search.trim() + '”' : selected?.access ? (viewOnly ? 'View-only access' : 'Shared list · Editor access') : selected ? 'Tasks in ' + selected.name : dateLong.format(new Date(today + 'T12:00:00'))}</p></div>
              {selected && !selected.access && !query && <div className="list-heading-actions">
                {!selected.inbox && <button className="secondary" onClick={() => setListEditor(selected)}><Pencil size={16}/>Edit list</button>}
                <button className="secondary" onClick={() => setSharingListId(selected.id)}><Share2 size={16}/>Share list</button>
                {!selected.inbox && <button className="secondary danger-button" onClick={() => confirmDeleteList(selected)}><Trash2 size={16}/>Delete list</button>}
              </div>}</header>}
            {!query && !viewOnly && <form className="quick-add" onSubmit={add}>
              <button type="button" className="quick-plus" aria-label="Open new task details" title="Open new task details"
                    aria-expanded={taskEditor === 'new'} aria-controls={taskEditor === 'new' ? 'task-details' : undefined}
                    onClick={event => {
                      taskTrigger.current = { id: 'new', button: event.currentTarget }
                      setTaskEditor('new')
                    }}><Plus size={20}/></button>
              <input className="quick-title" ref={quick} aria-label="New task title" maxLength={300} placeholder="Add a task…" value={text} onChange={e => setText(e.target.value)} autoFocus/>
              <DueDatePicker key={view} value={quickDue} onChange={setDue} allowClear={view !== 'today'}/>
              <button type="submit" className="primary add-button" disabled={busy || !text.trim()}>Add task</button>
            </form>}
            <section className="task-section" aria-label="Tasks">
              <div className="task-toolbar"><div className="filters" aria-label="Task status">{[['open','Open'],['completed','Completed'],['all','All']].map(([value, label]) => <button key={value} className={filter === value ? 'selected' : ''} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}{filter === value && <span>{shown.length}</span>}</button>)}</div>
                <div className="sort"><ArrowDownUp size={16}/><select aria-label="Sort tasks" value={sort} onChange={e => setSort(e.target.value)}><option value="due">Due date</option><option value="newest">Newest first</option><option value="title">Task name</option><option value="manual">Manual order</option></select><ChevronDown size={14}/></div>
              </div>
              {shown.length === 0 ? <div className="empty"><span>{filter === 'completed' ? <CheckCheck size={28}/> : <ClipboardList size={28}/>}</span><h2>{query ? 'No matching tasks' : filter === 'completed' ? 'No completed tasks' : 'No tasks to show'}</h2><p>{query ? 'Try a different search or status filter.' : filter === 'completed' ? 'Tasks appear here after you mark them complete.' : 'Tasks will appear here when they match this view.'}</p></div>
                : upcoming ? groups.map(group => <section className="task-group" key={group.name}><h2>{group.name}<span>{group.items.length}</span></h2>
                  <TaskRows tasks={group.items} manual={sort === 'manual'} canReorder={canReorderTask} move={moveTask} transfer={transferTask} row={taskRow}/></section>)
                  : <TaskRows flat={!grouped} tasks={grouped ? groups.flatMap(group => group.items) : shown} groups={grouped ? groups : undefined}
                    manual={sort === 'manual'} canReorder={canReorderTask} move={moveTask} transfer={transferTask} row={taskRow}/>}
            </section>
          </>}
        </main>
        <Suspense fallback={<p className="task-panel-loading" role="status">Loading task details…</p>}>
          {editingTask && <TaskEditor key={editingTask.id + ':' + (editingList?.access ?? 'owner')} task={editingTask}
            lists={editingList?.access ? [editingList] : ownLists} readOnly={editingList?.access === 'viewer'}
            fixedList={!!editingList?.access} refresh={refresh}
            remove={!editingList?.access ? () => setDeleteTarget({ kind: 'task', id: editingTask.id, name: editingTask.title }) : undefined}
            close={() => closeTask(editingTask.id)} saved={() => report('Task updated.')}/>}
          {draftTask && <TaskEditor key="new" task={draftTask} lists={lists.filter(list => list.access !== 'viewer')} refresh={refresh}
            close={() => closeTask('new')} saved={() => {
              if (taskTrigger.current?.id === 'new') {
                setText(''); setDue(''); setFilter('open')
              }
              report('Task added.')
            }}/>}
        </Suspense>
      </div>
    </div>
    {sharingList && (demo
      ? <Dialog title="Share list" close={() => setSharingListId(undefined)}>
        <p className="sharing-description">You’re using the demo. Open the regular Daylist server and sign in to invite other users to a list.</p>
        <button type="button" className="secondary" onClick={() => setSharingListId(undefined)}>Done</button>
      </Dialog>
      : <ShareListDialog key={sharingList.id} list={sharingList} close={() => setSharingListId(undefined)}/>)}
    {invitationsOpen && <InvitationsDialog invitations={invitations} close={() => setInvitationsOpen(false)}
      respond={async (listId, decision) => {
        await api('/lists/' + listId + '/invitation', 'PUT', { decision })
        await refresh()
        if (decision === 'accept') {
          setInvitationsOpen(false)
          navigate(listId)
        }
      }}/>}
    {deleteTarget && <DeleteConfirmation target={deleteTarget} close={() => setDeleteTarget(undefined)} remove={() => deleteItem(deleteTarget)}/>}
    {listEditor && <ListEditor list={listEditor === 'new' ? undefined : listEditor} close={() => setListEditor(undefined)} save={async (name, tone, emoji) => {
      const result = await api<List>(listEditor === 'new' ? '/lists' : '/lists/' + listEditor.id, listEditor === 'new' ? 'POST' : 'PATCH', { name, tone, emoji })
      await refresh()
      if (view !== 'settings') navigate(result.id)
      report(listEditor === 'new' ? 'List created.' : 'List updated.')
    }}/>}
    {notice && <p className={'notice' + (notice.error ? ' error' : '')} role={notice.error ? 'alert' : 'status'}>{notice.error ? <CircleAlert size={19}/> : <CircleCheck size={19}/>} {notice.text}<button className="icon-button" aria-label="Dismiss message" onClick={() => setNotice(undefined)}><X size={16}/></button></p>}
  </div>
}

createRoot(document.getElementById('root')!).render(<App/>)
if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => {})
