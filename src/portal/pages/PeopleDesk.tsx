import { useEffect, useMemo, useState } from 'react'
import { desk, type AccountRow, type InviteRow } from '../api'
import type { Mosque } from '../../types'

const INVITE_STATUS: Record<InviteRow['status'], string> = {
  pending: 'Waiting',
  used: 'Used',
  expired: 'Expired',
  revoked: 'Cancelled',
}

function roleLabel(role: string) {
  if (role === 'admin') return 'Owner'
  if (role === 'mosque_manager') return 'Mosque admin'
  return 'Member'
}

function when(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export function PeopleDesk() {
  const [rows, setRows] = useState<AccountRow[]>([])
  const [mosques, setMosques] = useState<Mosque[]>([])
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState('')
  const [mobile, setMobile] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<'mosque_manager' | 'admin'>('mosque_manager')
  const [mosqueIds, setMosqueIds] = useState<string[]>([])
  const [resetFor, setResetFor] = useState<string | null>(null)
  const [nextPassword, setNextPassword] = useState('')
  const [invites, setInvites] = useState<InviteRow[]>([])
  const [showInvite, setShowInvite] = useState(false)
  const [inviteMosque, setInviteMosque] = useState('')
  const [mosqueFilter, setMosqueFilter] = useState('')
  const [inviteName, setInviteName] = useState('')
  const [inviteMobile, setInviteMobile] = useState('')
  const [issued, setIssued] = useState<{ code: string; invite: InviteRow } | null>(null)

  const load = async () => {
    const [people, list, codes] = await Promise.all([desk.users(), desk.mosques(), desk.invites()])
    setRows(people)
    setMosques(list)
    setInvites(codes.invites)
  }

  const mosqueChoices = useMemo(() => {
    const q = mosqueFilter.trim().toLowerCase()
    const list = q ? mosques.filter((m) => `${m.name} ${m.address ?? ''}`.toLowerCase().includes(q)) : mosques
    return list.slice(0, 200)
  }, [mosqueFilter, mosques])

  const createInvite = async () => {
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const result = await desk.createInvite(inviteMosque, { name: inviteName, mobile: inviteMobile })
      setIssued(result)
      setInviteName('')
      setInviteMobile('')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the code')
    } finally {
      setSaving(false)
    }
  }

  const shareText = (result: { code: string; invite: InviteRow }) =>
    `Assalamu alaikum ${result.invite.name}. Your PrayNow admin code for ${result.invite.mosqueName} is ${result.code}. ` +
    `Open PrayNow, sign in with ${result.invite.mobile}, then go to More > I manage a mosque. The code works for 48 hours.`

  useEffect(() => {
    let live = true
    void load()
      .catch((err: unknown) => {
        if (live) setError(err instanceof Error ? err.message : 'Could not load accounts')
      })
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
    }
  }, [])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return rows
    return rows.filter((row) =>
      [row.full_name, row.email, row.mobile || '', row.role].join(' ').toLowerCase().includes(q),
    )
  }, [query, rows])

  const create = async () => {
    setSaving(true)
    setError('')
    setNotice('')
    try {
      await desk.createUser({ fullName: name, mobile, password, email: email || undefined, role, mosqueIds })
      setName('')
      setMobile('')
      setEmail('')
      setPassword('')
      setMosqueIds([])
      setShowForm(false)
      await load()
      setNotice('Account created. They sign in on the phone with that mobile and password.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the account')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section>
      <header className="page-head">
        <div>
          <p className="eyebrow">People</p>
          <h2>Accounts and sign-in</h2>
        </div>
        <div className="head-actions">
          <button type="button" className="solid" onClick={() => setShowInvite((open) => !open)}>
            {showInvite ? 'Close' : 'Invite an admin'}
          </button>
          <button type="button" className="ghost dark" onClick={() => setShowForm((open) => !open)}>
            {showForm ? 'Close' : 'New account'}
          </button>
        </div>
      </header>
      {error ? <p className="error">{error}</p> : null}
      {notice ? <p className="ok">{notice}</p> : null}

      {showInvite ? (
        <form
          className="panel form-grid"
          onSubmit={(event) => {
            event.preventDefault()
            void createInvite()
          }}
        >
          <p className="muted span-all">
            Verify the person first, for example by calling the mosque's listed number. The code works once, only for
            their mobile number, for 48 hours. They enter it in the app under More &gt; I manage a mosque.
          </p>
          <label>
            Find mosque
            <input value={mosqueFilter} onChange={(e) => setMosqueFilter(e.target.value)} placeholder="Name or address" />
          </label>
          <label>
            Mosque
            <select value={inviteMosque} onChange={(e) => setInviteMosque(e.target.value)} required>
              <option value="">Choose…</option>
              {mosqueChoices.map((mosque) => (
                <option key={mosque.id} value={mosque.id}>
                  {mosque.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Their name
            <input value={inviteName} onChange={(e) => setInviteName(e.target.value)} required />
          </label>
          <label>
            Their mobile
            <input
              value={inviteMobile}
              onChange={(e) => setInviteMobile(e.target.value.replace(/\D/g, '').slice(0, 15))}
              required
              minLength={10}
              inputMode="numeric"
            />
          </label>
          <button type="submit" className="solid" disabled={saving}>
            {saving ? 'Creating…' : 'Create code'}
          </button>
          {issued ? (
            <div className="invite-code span-all">
              <div className="muted">Code for {issued.invite.name} · {issued.invite.mosqueName}</div>
              <strong>{issued.code}</strong>
              <div className="muted">Shown only now. Send it to them directly.</div>
              <a
                className="solid slim"
                href={`https://wa.me/?text=${encodeURIComponent(shareText(issued))}`}
                target="_blank"
                rel="noreferrer"
              >
                Share on WhatsApp
              </a>
            </div>
          ) : null}
        </form>
      ) : null}

      {showForm ? (
        <form
          className="panel form-grid"
          onSubmit={(event) => {
            event.preventDefault()
            void create()
          }}
        >
          <label>
            Full name
            <input value={name} onChange={(e) => setName(e.target.value)} required />
          </label>
          <label>
            Mobile
            <input value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, '').slice(0, 15))} required inputMode="numeric" />
          </label>
          <label>
            Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Optional for a mosque admin" />
          </label>
          <label>
            Password
            <input type="text" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} autoComplete="new-password" />
          </label>
          <label>
            Role
            <select value={role} onChange={(e) => setRole(e.target.value as 'mosque_manager' | 'admin')}>
              <option value="mosque_manager">Mosque admin</option>
              <option value="admin">Owner</option>
            </select>
          </label>
          <fieldset className="checks">
            <legend>Assign mosques</legend>
            {mosques.map((mosque) => (
              <label key={mosque.id} className="check">
                <input
                  type="checkbox"
                  checked={mosqueIds.includes(String(mosque.id))}
                  onChange={() =>
                    setMosqueIds((ids) =>
                      ids.includes(String(mosque.id)) ? ids.filter((id) => id !== String(mosque.id)) : [...ids, String(mosque.id)],
                    )
                  }
                />
                {mosque.name}
              </label>
            ))}
          </fieldset>
          <button type="submit" className="solid" disabled={saving}>
            {saving ? 'Creating…' : 'Create account'}
          </button>
        </form>
      ) : null}

      <label className="search">
        Search
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, mobile, or email" />
      </label>

      {loading ? <p className="muted">Loading accounts…</p> : null}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Sign-in</th>
              <th>Role</th>
              <th>Mosques</th>
              <th>Joined</th>
              <th>Access</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.id}>
                <td>
                  <strong>{row.full_name}</strong>
                </td>
                <td>
                  <div>{row.mobile || '—'}</div>
                  <div className="muted">{row.email}</div>
                  {resetFor === row.id ? (
                    <form
                      className="inline-reset"
                      onSubmit={(event) => {
                        event.preventDefault()
                        setError('')
                        void desk
                          .updateUser(row.id, { password: nextPassword })
                          .then(async () => {
                            setResetFor(null)
                            setNextPassword('')
                            setNotice(`New password saved for ${row.full_name}.`)
                          })
                          .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Could not set the password'))
                      }}
                    >
                      <input
                        type="text"
                        value={nextPassword}
                        onChange={(e) => setNextPassword(e.target.value)}
                        placeholder="New password"
                        minLength={6}
                        required
                      />
                      <button type="submit" className="solid slim">Save</button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      className="linkish"
                      onClick={() => {
                        setResetFor(row.id)
                        setNextPassword('')
                      }}
                    >
                      Set a new password
                    </button>
                  )}
                </td>
                <td>{roleLabel(row.role)}</td>
                <td>
                  {row.assignments?.length ? (
                    row.assignments.map((item) => (
                      <div key={item.mosque_id} className="assigned">
                        <span>{item.mosque_name}</span>
                        {row.role === 'mosque_manager' ? (
                          <button
                            type="button"
                            className="linkish"
                            onClick={() => {
                              setError('')
                              void desk
                                .removeAdmin(item.mosque_id, row.id)
                                .then(() => load())
                                .then(() => setNotice(`${row.full_name} is no longer an admin of ${item.mosque_name}.`))
                                .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Could not remove'))
                            }}
                          >
                            Remove
                          </button>
                        ) : null}
                      </div>
                    ))
                  ) : (
                    <div>—</div>
                  )}
                  {row.role === 'mosque_manager' ? (
                    <select
                      defaultValue=""
                      onChange={(event) => {
                        const mosqueId = event.target.value
                        event.target.value = ''
                        if (!mosqueId) return
                        void desk
                          .assignMosque(mosqueId, row.id)
                          .then(() => load())
                          .then(() => setNotice('Mosque assigned.'))
                          .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Could not assign'))
                      }}
                    >
                      <option value="">Assign a mosque…</option>
                      {mosques.map((mosque) => (
                        <option key={mosque.id} value={mosque.id}>
                          {mosque.name}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </td>
                <td>{when(row.created_at)}</td>
                <td>
                  <button
                    type="button"
                    className={row.is_active ? 'chip on' : 'chip'}
                    onClick={() => {
                      void desk
                        .updateUser(row.id, { isActive: !row.is_active })
                        .then(() => load())
                        .then(() => setNotice(row.is_active ? 'Account turned off.' : 'Account turned on.'))
                        .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Could not update access'))
                    }}
                  >
                    {row.is_active ? 'Can sign in' : 'Turned off'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 className="sub-head">Admin codes</h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>For</th>
              <th>Mosque</th>
              <th>Status</th>
              <th>Created</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {invites.length === 0 ? (
              <tr>
                <td colSpan={5} className="muted">
                  No codes yet.
                </td>
              </tr>
            ) : null}
            {invites.map((invite) => (
              <tr key={invite.id}>
                <td>
                  <strong>{invite.name}</strong>
                  <div className="muted">{invite.mobile}</div>
                </td>
                <td>{invite.mosqueName}</td>
                <td>{INVITE_STATUS[invite.status]}</td>
                <td>{when(invite.createdAt)}</td>
                <td>
                  {invite.status === 'pending' ? (
                    <button
                      type="button"
                      className="linkish"
                      onClick={() => {
                        setError('')
                        void desk
                          .revokeInvite(invite.id)
                          .then(() => load())
                          .then(() => setNotice(`Code for ${invite.name} cancelled.`))
                          .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Could not cancel'))
                      }}
                    >
                      Cancel code
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
