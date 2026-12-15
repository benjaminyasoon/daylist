import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, ExternalLink, Pencil, Plus, Trash2, X } from 'lucide-react'
import { type List, type Step, type Task } from '../model.ts'
import { api } from './api.ts'
import { DueDatePicker } from './due-date-picker.tsx'
import { NotesEditor } from './notes-editor.tsx'

type TaskValues = { title: string; due: string | null; listId: number; jiraKey?: string; notesHtml?: string; steps?: { title: string; done: boolean }[] }
type TaskDraft = Pick<Task, 'title' | 'due' | 'listId'>

export default function TaskEditor({ task, lists, close, refresh, saved, remove, readOnly = false, fixedList = false }: {
  task: Task | TaskDraft; lists: List[]; close: () => void; refresh: () => Promise<void>;
  saved: () => void; remove?: () => void; readOnly?: boolean; fixedList?: boolean
}) {
  const panel = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = panel.current
    if (!element) return
    const compact = window.matchMedia('(max-width: 940px)')
    const update = () => {
      if (element.open) element.close()
      if (compact.matches) element.showModal()
      else element.show()
    }
    update()
    compact.addEventListener('change', update)
    return () => {
      compact.removeEventListener('change', update)
      if (element.open) element.close()
    }
  }, [])

  const existing = 'id' in task ? task : undefined
  const [draftDue, setDraftDue] = useState(task.due ?? '')
  const [initialKey] = useState(existing?.jiraKey ?? '')
  const [notesHtml, setNotesHtml] = useState<string>()
  const [draftSteps, setDraftSteps] = useState<Step[]>([])
  const stepSequence = useRef(0)
  const [stepText, setStepText] = useState('')
  const [stepEdit, setStepEdit] = useState<{ id: number; title: string }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const base = existing ? '/tasks/' + existing.id : '/tasks'
  const steps = existing?.steps ?? draftSteps
  const completed = steps.filter(step => step.done).length

  async function run(work: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await work() }
    catch (err) { setError((err as Error).message) }
    finally { setBusy(false) }
  }
  async function addStep() {
    const title = stepText.trim()
    if (existing) {
      await api(base + '/steps', 'POST', { title })
      setStepText('')
      await refresh()
    } else {
      const id = ++stepSequence.current
      setDraftSteps(current => [...current, { id, title, done: 0 }])
      setStepText('')
    }
  }
  async function updateStep(step: Step, change: { title?: string; done?: boolean }) {
    if (existing) {
      await api(base + '/steps/' + step.id, 'PATCH', change)
      await refresh()
    } else {
      const title = change.title?.trim() ?? step.title
      const done = change.done === undefined ? step.done : Number(change.done)
      setDraftSteps(current => current.map(item => item.id === step.id ? { ...step, title, done } : item))
    }
    setStepEdit(undefined)
  }
  async function removeStep(id: number) {
    if (existing) {
      await api(base + '/steps/' + id, 'DELETE')
      await refresh()
    } else setDraftSteps(current => current.filter(step => step.id !== id))
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (readOnly || stepEdit) return
    const fields = new FormData(event.currentTarget)
    const jiraKey = String(fields.get('jiraKey'))
    const values: TaskValues = {
      title: String(fields.get('title')),
      due: (existing ? String(fields.get('due') || '') : draftDue) || null,
      listId: fixedList ? task.listId : Number(fields.get('listId'))
    }
    if (jiraKey !== initialKey) values.jiraKey = jiraKey
    if (notesHtml !== undefined) values.notesHtml = notesHtml
    await run(async () => {
      if (existing) {
        if (stepText.trim()) await addStep()
        await api(base, 'PATCH', values)
      } else {
        values.steps = draftSteps.map(step => ({ title: step.title, done: Boolean(step.done) }))
        if (stepText.trim()) values.steps.push({ title: stepText.trim(), done: false })
        await api(base, 'POST', values)
      }
      saved()
      close()
      await refresh()
    })
  }
  return <dialog id="task-details" className="task-details-panel" ref={panel} aria-labelledby="task-details-title"
    onCancel={event => { event.preventDefault(); close() }}
    onKeyDown={event => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.currentTarget.matches(':modal')) close()
    }}
    onClick={event => {
      if (event.target !== event.currentTarget || !event.currentTarget.matches(':modal')) return
      const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect()
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) close()
    }}>
    <header className="task-details-header">
      <h2 id="task-details-title">{existing ? 'Task details' : 'New task'}</h2>
      <button type="button" className="icon-button" aria-label="Close task details" title="Close task details" onClick={close}><X size={20}/></button>
    </header>
    <form onSubmit={submit} className="task-details-form">
      <div className="task-details-fields">
        <fieldset className="task-access-fields" disabled={readOnly}>
          <label>Task name<input name="title" autoFocus={!readOnly} maxLength={300} defaultValue={task.title} required/></label>
          <div className="field-grid">
            {existing ? <label>Due date<input type="date" name="due" defaultValue={task.due ?? ''}/></label>
              : <DueDatePicker field value={draftDue} onChange={setDraftDue}/>}
            <label>List<select name="listId" disabled={fixedList} defaultValue={task.listId}>{lists.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          </div>
          <div className="task-key">
            <label>Jira issue key<input name="jiraKey" maxLength={80} defaultValue={initialKey} placeholder="e.g. OPS-142"/></label>
            {existing?.jiraUrl && <a className="jira-link" href={existing.jiraUrl} target="_blank" rel="noreferrer"><ExternalLink size={15}/>Open linked Jira issue</a>}
          </div>

          <section className="task-steps" aria-label="Task steps">
            <div className="steps-heading"><h3>Steps</h3>{steps.length > 0 && <span>{completed} of {steps.length} complete</span>}</div>
            {steps.length > 0 && <ul className="step-list">{steps.map(step => <li className="step-row" key={step.id}>
              <input type="checkbox" className="step-check" aria-label={step.title} checked={Boolean(step.done)} disabled={busy}
                onChange={event => { const done = event.currentTarget.checked; void run(() => updateStep(step, { done })) }}/>
              {stepEdit?.id === step.id ? <>
                <input className="step-input" aria-label="Edit step" autoFocus value={stepEdit.title} maxLength={300}
                  onChange={event => setStepEdit({ id: step.id, title: event.target.value })}
                  onKeyDown={event => {
                    if (event.key === 'Enter') { event.preventDefault(); if (!event.nativeEvent.isComposing && stepEdit.title.trim()) void run(() => updateStep(step, { title: stepEdit.title })) }
                    if (event.key === 'Escape') { event.preventDefault(); setStepEdit(undefined) }
                  }}/>
                <button type="button" className="icon-button" aria-label="Save step" title="Save step" disabled={busy || !stepEdit.title.trim()}
                  onClick={() => void run(() => updateStep(step, { title: stepEdit.title }))}><Check size={17}/></button>
                <button type="button" className="icon-button" aria-label="Cancel step edit" title="Cancel step edit" onClick={() => setStepEdit(undefined)}><X size={17}/></button>
              </> : <>
                <span className={'step-title' + (step.done ? ' checked' : '')}>{step.title}</span>
                {!readOnly && <><button type="button" className="icon-button" aria-label={'Edit ' + step.title} title="Edit step" disabled={busy} onClick={() => setStepEdit({ id: step.id, title: step.title })}><Pencil size={15}/></button>
                <button type="button" className="icon-button step-delete" aria-label={'Remove ' + step.title} title="Remove step" disabled={busy}
                  onClick={() => void run(() => removeStep(step.id))}><Trash2 size={15}/></button></>}
              </>}
            </li>)}</ul>}
            {!readOnly && <div className="step-add">
              <input className="step-input" aria-label="New step" value={stepText} maxLength={300} placeholder="Add a step…"
                onChange={event => setStepText(event.target.value)} onKeyDown={event => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    if (!event.nativeEvent.isComposing && stepText.trim()) void run(addStep)
                  }
                }}/>
              <button type="button" className="secondary" disabled={busy || !stepText.trim()}
                onClick={() => void run(addStep)}><Plus size={16}/>Add step</button>
            </div>}
          </section>

        </fieldset>
        <NotesEditor text={existing?.notes ?? ''} html={existing?.notesHtml ?? null} change={setNotesHtml} readOnly={readOnly}/>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      {!readOnly && <div className="task-details-actions">
        {remove && <button type="button" className="secondary danger-button task-delete" disabled={busy} onClick={remove}>
          <Trash2 size={16}/>Delete task
        </button>}
        <button className="primary" disabled={busy || !!stepEdit}>{existing ? 'Save task' : 'Create task'}</button>
      </div>}
    </form>
  </dialog>
}
