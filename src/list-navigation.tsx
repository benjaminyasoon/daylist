import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Inbox, Share2, Trash2 } from 'lucide-react'
import { type List, type OrderMove, type Task } from '../model.ts'
import { ReorderHandle, useReorder } from './reorder.tsx'

export function ListNavigation({ lists, openTasks, active, select, move, share, remove, taskDestination }: {
  lists: List[]
  openTasks: Task[]
  active?: number
  select: (id: number) => void
  move?: (change: OrderMove) => Promise<void>
  share?: (list: List) => void
  remove?: (list: List) => void
  taskDestination?: number
}) {
  const reorder = useReorder(move ? lists.map(list => list.id) : [], async change => { await move?.(change) })
  const [menu, setMenu] = useState<{ list: List; x: number; y: number; trigger: HTMLButtonElement }>()
  const menuPanel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menu) return
    menuPanel.current?.querySelector('button')?.focus()
    const dismiss = (event: PointerEvent) => {
      if (!menuPanel.current?.contains(event.target as Node)) setMenu(undefined)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [menu])

  function openMenu(list: List, trigger: HTMLButtonElement, point?: { x: number; y: number }) {
    const rect = trigger.getBoundingClientRect()
    const x = point?.x ?? rect.left
    const y = point?.y ?? rect.bottom
    const height = remove && !list.inbox ? 90 : 52
    setMenu({ list, trigger, x: Math.min(x, window.innerWidth - 166), y: Math.min(y, window.innerHeight - height) })
  }

  return <nav aria-label={move ? 'My lists' : 'Shared with me'} className="nav-list" {...reorder.container}>
    {lists.map(list => <div key={list.id} className="list-nav-row" {...reorder.row(list.id)}
      data-task-destination={move ? list.id : undefined} data-task-hover={taskDestination === list.id ? '' : undefined}
      onContextMenu={share ? event => {
      event.preventDefault()
      const trigger = event.currentTarget.querySelector<HTMLButtonElement>('.nav-item')
      if (trigger) openMenu(list, trigger, event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : undefined)
    } : undefined}>
      <button type="button" className={'nav-item' + (active === list.id ? ' active' : '')} onClick={() => select(list.id)}
        aria-current={active === list.id ? 'page' : undefined}
        onKeyDown={share ? event => {
          if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
          event.preventDefault()
          openMenu(list, event.currentTarget)
        } : undefined}>
        <span className={'list-nav-icon' + (list.emoji ? '' : ' ' + list.tone)}>
          {list.inbox ? <Inbox size={18}/> : list.emoji ? <span className="list-emoji" aria-hidden="true">{list.emoji}</span> : <i/>}
        </span>
        <span>{list.name}</span><span className="nav-count">{openTasks.filter(task => task.listId === list.id).length}</span>
      </button>
      {reorder.enabled && <ReorderHandle name={list.name} className="list-grip" {...reorder.handle(list.id)}/>}
    </div>)}
    {menu && share && createPortal(<div ref={menuPanel} className="list-context-menu" style={{ left: menu.x, top: menu.y }}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setMenu(undefined)
      }}
      onKeyDown={event => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        menu.trigger.focus()
        setMenu(undefined)
      }}>
      <button type="button" className="account-sign-out"
        onClick={() => {
          menu.trigger.focus()
          setMenu(undefined)
          share(menu.list)
        }}><Share2 size={16}/>Share list</button>
      {remove && !menu.list.inbox && <button type="button" className="account-sign-out danger-button" onClick={() => {
        menu.trigger.focus()
        setMenu(undefined)
        remove(menu.list)
      }}><Trash2 size={16}/>Delete list</button>}
    </div>, document.body)}
  </nav>
}
