import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

export function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} onCancel={e => { e.preventDefault(); close() }} onClick={e => { if (e.target === e.currentTarget) close() }} aria-label={title}>
    <div className="dialog-inner"><div className="dialog-heading"><h2>{title}</h2><button type="button" className="icon-button" onClick={close} aria-label="Close"><X size={20}/></button></div>{children}</div>
  </dialog>
}
