import { useEffect, useId, useRef, useState } from 'react'
import { LogOut } from 'lucide-react'
import { type User } from '../model.ts'

export function AccountMenu({ user, initials, demo, signOut }: {
  user: User
  initials: string
  demo: boolean
  signOut: () => Promise<void>
}) {
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)

  useEffect(() => {
    if (!open) return
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])

  async function handleSignOut() {
    setSigningOut(true)
    try { await signOut() }
    finally { setSigningOut(false) }
  }

  return <div ref={root} className="account-menu"
    onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
    }}
    onKeyDown={event => {
      if (!open || event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      trigger.current?.focus()
    }}>
    <button ref={trigger} type="button" className="avatar account-trigger" aria-label="Account" title="Account"
      aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(current => !current)}>
      {initials}
    </button>
    {open && <div id={id} role="group" aria-label="Account details" className="account-popover">
      <div className="account-identity">
        <strong>{user.name}</strong>
        <small>{demo ? 'Demo workspace' : user.email}</small>
      </div>
      {demo ? <p className="account-demo">Sign-in is available on the regular Daylist server.</p>
        : <button type="button" className="account-sign-out" disabled={signingOut} onClick={() => void handleSignOut()}>
          <LogOut size={17}/>{signingOut ? 'Signing out…' : 'Sign out'}
        </button>}
    </div>}
  </div>
}
