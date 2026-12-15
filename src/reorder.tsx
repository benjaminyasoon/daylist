import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { GripVertical } from 'lucide-react'
import { type OrderMove } from '../model.ts'

type Transfer = {
  sourceList: (id: number) => number | undefined
  highlight: (listId?: number) => void
  move: (id: number, listId: number) => Promise<void>
}

export function useReorder(ids: number[], move: (change: OrderMove) => Promise<void>, transfer?: Transfer) {
  const drag = useRef<{ pointerId: number; id: number; x: number; y: number; active: boolean }>(null)
  const suppressClick = useRef(false)
  const saving = useRef(false)
  const [drop, setDrop] = useState<OrderMove>()
  const [draggingId, setDraggingId] = useState<number>()
  const enabled = ids.length > 1
  const canMove = (id: number) => enabled && ids.includes(id)
  const canDrag = (id: number) => (enabled || !!transfer) && ids.includes(id)

  function getDrop(event: PointerEvent<HTMLElement>, sourceId: number, element: Element | null): OrderMove | undefined {
    const row = element?.closest<HTMLElement>('[data-order-id]')
    if (!row || !event.currentTarget.contains(row)) return
    const targetId = Number(row.dataset.orderId)
    if (targetId === sourceId) return
    const { top, height } = row.getBoundingClientRect()
    return { id: sourceId, targetId, placement: event.clientY < top + height / 2 ? 'before' : 'after' }
  }

  function getDestination(sourceId: number, element: Element | null) {
    const list = element?.closest<HTMLElement>('[data-task-destination]')
    if (!transfer || !list) return
    const id = Number(list.dataset.taskDestination)
    if (id !== transfer.sourceList(sourceId)) return id
  }

  function endDrag(event: PointerEvent<HTMLElement>) {
    if (drag.current?.pointerId !== event.pointerId) return
    drag.current = null
    setDrop(undefined)
    setDraggingId(undefined)
    transfer?.highlight(undefined)
  }

  function startDrag(event: PointerEvent<HTMLElement>, id: number, capture: HTMLElement, active: boolean) {
    if (event.button !== 0 || drag.current || saving.current) return
    capture.setPointerCapture(event.pointerId)
    drag.current = { pointerId: event.pointerId, id, x: event.clientX, y: event.clientY, active }
    if (active) setDraggingId(id)
  }

  async function save(mutation: () => Promise<void>, handle?: HTMLButtonElement) {
    if (saving.current) return
    saving.current = true
    try { await mutation() }
    finally {
      saving.current = false
      if (handle) requestAnimationFrame(() => {
        if (handle.isConnected && document.activeElement === document.body) handle.focus({ preventScroll: true })
      })
    }
  }

  return {
    enabled,
    canDrag,
    container: {
      onPointerDownCapture() { suppressClick.current = false },
      onClickCapture(event: MouseEvent<HTMLElement>) {
        if (!suppressClick.current || event.detail === 0) return
        suppressClick.current = false
        event.preventDefault()
        event.stopPropagation()
      },
      onPointerMove(event: PointerEvent<HTMLElement>) {
        const source = drag.current
        if (source?.pointerId !== event.pointerId) return
        if (!source.active) {
          if (Math.hypot(event.clientX - source.x, event.clientY - source.y) < 5) return
          source.active = true
          suppressClick.current = true
          setDraggingId(source.id)
        }
        const element = document.elementFromPoint(event.clientX, event.clientY)
        const destination = getDestination(source.id, element)
        transfer?.highlight(destination)
        setDrop(destination === undefined ? getDrop(event, source.id, element) : undefined)
      },
      onPointerCancel: endDrag,
      onLostPointerCapture: endDrag,
      onPointerUp(event: PointerEvent<HTMLElement>) {
        const source = drag.current
        if (source?.pointerId !== event.pointerId) return
        endDrag(event)
        if (!source.active) return
        const element = document.elementFromPoint(event.clientX, event.clientY)
        const destination = getDestination(source.id, element)
        if (destination !== undefined && transfer) {
          void save(() => transfer.move(source.id, destination))
          return
        }
        const change = getDrop(event, source.id, element)
        if (change) void save(() => move(change))
      }
    },
    row(id: number) {
      return {
        'data-order-id': canMove(id) ? id : undefined,
        'data-draggable-task': transfer && canDrag(id) ? '' : undefined,
        'data-drop': drop?.targetId === id ? drop.placement : undefined,
        'data-dragging': draggingId === id ? '' : undefined
      }
    },
    rowPointerDown(id: number, event: PointerEvent<HTMLElement>) {
      if (!canDrag(id) || event.pointerType === 'touch') return
      const target = event.target as Element
      const control = target.closest<HTMLElement>('button, a, input')
      if (control && !control.classList.contains('task-title')) return
      startDrag(event, id, control ?? event.currentTarget, false)
    },
    handle(id: number) {
      return {
        onPointerDown(event: PointerEvent<HTMLButtonElement>) {
          startDrag(event, id, event.currentTarget, true)
        },
        onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
          event.preventDefault()
          const before = event.key === 'ArrowUp'
          const targetId = ids[ids.indexOf(id) + (before ? -1 : 1)]
          if (targetId !== undefined) void save(() => move({ id, targetId, placement: before ? 'before' : 'after' }), event.currentTarget)
        }
      }
    }
  }
}

export function ReorderHandle({ name, className = '', ...events }: {
  name: string
  className?: string
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void
}) {
  return <button type="button" className={'icon-button reorder-grip ' + className} aria-label={'Reorder ' + name}
    aria-keyshortcuts="ArrowUp ArrowDown" title="Drag to reorder or use the Up and Down arrow keys"
    {...events}><GripVertical size={17}/></button>
}
