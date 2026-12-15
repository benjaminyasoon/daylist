import { useEffect, useId, useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { localDate } from '../model.ts'

const monthFormat = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' })
const dayFormat = new Intl.DateTimeFormat('en', { dateStyle: 'full' })
const shortFormat = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' })
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const asDate = (day: string) => new Date(day + 'T12:00:00')
const firstOfMonth = (date: Date, offset = 0) => {
  const first = new Date(date)
  first.setDate(1)
  first.setMonth(first.getMonth() + offset)
  return first
}

export function DueDatePicker({ value, onChange, field = false, allowClear = true }: {
  value: string
  onChange: (day: string) => void
  field?: boolean
  allowClear?: boolean
}) {
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const initialDay = useRef<HTMLButtonElement>(null)
  const [month, setMonth] = useState<Date>()
  const today = localDate()
  const open = month !== undefined

  useEffect(() => {
    if (!open) return
    initialDay.current?.focus()
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setMonth(undefined)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])

  function close() {
    setMonth(undefined)
    trigger.current?.focus()
  }

  function select(day: string) {
    onChange(day)
    close()
  }

  const dateLabel = value ? (value === today ? 'Today' : shortFormat.format(asDate(value))) : ''
  const leadingDays = month ? (month.getDay() + 6) % 7 : 0
  const dayCount = month ? new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate() : 0

  return <div ref={root} className={'due-picker' + (field ? ' due-picker-field' : '')}
    onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setMonth(undefined)
    }}
    onKeyDown={event => {
      if (event.key !== 'Escape' || !open) return
      event.preventDefault()
      event.stopPropagation()
      close()
    }}>
    {field && <label htmlFor={id + '-trigger'}>Due date</label>}
    <button ref={trigger} id={id + '-trigger'} type="button" className={'date-button' + (value ? ' chosen' : '')}
      aria-label={dateLabel ? 'Change task due date, ' + dateLabel : 'Set task due date'}
      aria-expanded={open} aria-haspopup="dialog" aria-controls={open ? id : undefined}
      onClick={() => open ? close() : setMonth(firstOfMonth(asDate(value || today)))}>
      <CalendarDays size={19}/>{(dateLabel || field) && <span>{dateLabel || 'Set date'}</span>}
    </button>
    {month && <div id={id} role="dialog" aria-label="Choose task due date" className="date-calendar">
      <div className="date-calendar-header">
        <button type="button" className="icon-button" aria-label="Previous month" onClick={() => setMonth(firstOfMonth(month, -1))}><ChevronLeft size={18}/></button>
        <strong aria-live="polite">{monthFormat.format(month)}</strong>
        <button type="button" className="icon-button" aria-label="Next month" onClick={() => setMonth(firstOfMonth(month, 1))}><ChevronRight size={18}/></button>
      </div>
      <div className="date-calendar-days">
        {weekdays.map(day => <span key={day} aria-hidden="true">{day}</span>)}
        {Array.from({ length: leadingDays }, (_, index) => <span key={'blank-' + index} aria-hidden="true"/>)}
        {Array.from({ length: dayCount }, (_, index) => {
          const date = new Date(month)
          date.setDate(index + 1)
          const day = localDate(date)
          return <button key={day} type="button" ref={day === (value || today) ? initialDay : undefined}
            aria-label={dayFormat.format(date)} aria-current={day === today ? 'date' : undefined}
            aria-pressed={day === value} onClick={() => select(day)}>{date.getDate()}</button>
        })}
      </div>
      <div className="date-calendar-actions">
        <button type="button" className="secondary" onClick={() => select(today)}>Today</button>
        {allowClear && value && <button type="button" className="secondary" onClick={() => select('')}>Clear date</button>}
      </div>
    </div>}
  </div>
}
