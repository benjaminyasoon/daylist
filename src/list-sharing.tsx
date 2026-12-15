import { useEffect, useState, type FormEvent } from 'react'
import { api } from './api.ts'
import { Dialog } from './dialog.tsx'
import { type List, type ListInvitation, type ListMember, type ListRole } from '../model.ts'

function AccessChoice({ value, label, disabled, change }: {
  value: ListRole; label: string; disabled?: boolean; change: (role: ListRole) => void
}) {
  return <select aria-label={label} value={value} disabled={disabled} onChange={event => change(event.target.value as ListRole)}>
    <option value="viewer">Viewer</option>
    <option value="editor">Editor</option>
  </select>
}

export function ShareListDialog({ list, close }: { list: List; close: () => void }) {
  const path = '/lists/' + list.id + '/members'
  const [members, setMembers] = useState<ListMember[]>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<ListRole>('viewer')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    api<{ members: ListMember[] }>(path).then(
      result => { if (active) setMembers(result.members) },
      failure => { if (active) setError(failure.message) }
    )
    return () => { active = false }
  }, [path])

  async function change(work: () => Promise<unknown>, message: string) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await work()
      setNotice(message)
      setMembers((await api<{ members: ListMember[] }>(path)).members)
    } catch (failure) { setError((failure as Error).message) }
    finally { setBusy(false) }
  }

  function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    void change(async () => {
      await api(path, 'POST', { email, role })
      setEmail('')
    }, 'Invitation sent in Daylist.')
  }

  return <Dialog title="Share list" close={close}>
    <p className="sharing-description">Invite a Daylist user to <strong>{list.name}</strong>. They’ll see the invitation in Daylist.</p>
    <form className="invite-form" onSubmit={invite}>
      <label>Email address<input type="email" required maxLength={200} value={email} onChange={event => setEmail(event.target.value)}/></label>
      <label>Access<AccessChoice value={role} label="Invitation access" change={setRole}/></label>
      <p className="sharing-description">Viewers can read all tasks in this list. Editors can also add, edit, and complete tasks.</p>
      <button type="submit" className="primary" disabled={busy || !email.trim()}>Invite</button>
    </form>
    <section className="sharing-members" aria-label="People with access">
      <h3>People with access</h3>
      {members?.length === 0 && <p className="sharing-description">Only you have access.</p>}
      {members?.map(member => <div key={member.userId} className="sharing-person">
        <div><strong>{member.email}</strong><small>{member.accepted ? member.name : 'Invitation pending'}</small></div>
        <AccessChoice value={member.role} label={'Access for ' + member.email} disabled={busy}
          change={next => void change(() => api(path + '/' + member.userId, 'PATCH', { role: next }), 'Access updated.')}/>
        <button type="button" className="secondary" disabled={busy} aria-label={'Remove access for ' + member.email}
          onClick={() => void change(() => api(path + '/' + member.userId, 'DELETE'), 'Access removed.')}>Remove</button>
      </div>)}
    </section>
    {notice && <p className="sharing-description" role="status">{notice}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </Dialog>
}

export function InvitationsDialog({ invitations, close, respond }: {
  invitations: ListInvitation[]
  close: () => void
  respond: (listId: number, decision: 'accept' | 'decline') => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function choose(listId: number, decision: 'accept' | 'decline') {
    setBusy(true)
    setError('')
    try { await respond(listId, decision) }
    catch (failure) { setError((failure as Error).message) }
    finally { setBusy(false) }
  }

  return <Dialog title="List invitations" close={close}>
    {invitations.length === 0 && <p className="sharing-description">You have no pending invitations.</p>}
    {invitations.map(invitation => <div className="sharing-person" key={invitation.listId}>
      <div><strong>{invitation.listName}</strong><small>{invitation.ownerName} invited you as {invitation.role === 'viewer' ? 'a Viewer' : 'an Editor'}.</small></div>
      <button type="button" className="secondary" disabled={busy} onClick={() => void choose(invitation.listId, 'decline')}>Decline</button>
      <button type="button" className="primary" disabled={busy} onClick={() => void choose(invitation.listId, 'accept')}>Accept</button>
    </div>)}
    {error && <p className="form-error" role="alert">{error}</p>}
  </Dialog>
}
