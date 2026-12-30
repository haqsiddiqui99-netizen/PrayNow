import { useEffect, useState } from 'react'
import { desk, type AdminChangeRow, type AdminRequestRow, type CorrectionRow, type DetailChangeRow, type MosqueRequestRow } from '../api'
import { DetailChangeCard } from './DetailChanges'

type Queue = 'requests' | 'reports' | 'details' | 'admins' | 'changes'

const ROLE_AT_MOSQUE: Record<AdminRequestRow['roleAtMosque'], string> = {
  imam: 'Imam',
  committee: 'Committee member',
  muezzin: 'Muezzin',
  other: 'Other',
}

const TOPIC_WORDS: Record<string, string> = {
  timings: 'prayer times',
  photos: 'photos',
  location: 'exact location',
  people: 'imam and committee',
  other: 'other details',
}

function membersLine(item: MosqueRequestRow) {
  const people = [
    ...(item.imams ?? []).map((p) => ({ ...p, role: 'imam' })),
    ...(item.moazzins ?? []).map((p) => ({ ...p, role: "mo'azzin" })),
    ...(item.committee ?? []).map((p) => ({ ...p, role: p.role ?? 'member' })),
  ]
  return people.map((p) => [p.name, `(${p.role.replace(/_/g, ' ')})`, p.mobile].filter(Boolean).join(' ')).join(' · ')
}

function timingLine(item: MosqueRequestRow) {
  const parts: string[] = []
  for (const name of ["Fajr", "Dhuhr", "Asr", "Maghrib", "Isha"]) {
    const slot = item.timings?.[name]
    const bits: string[] = []
    if (name === "Maghrib" && item.maghribOffsetMinutes != null) bits.push(`sunset +${item.maghribOffsetMinutes}m`)
    else if (slot?.azan) bits.push(slot.azan)
    if (slot?.jamat) bits.push(slot.jamat)
    if (bits.length) parts.push(`${name} ${bits.join(" / ")}`)
  }
  ;(item.jumaSessions ?? []).forEach((j, i, all) => {
    const bits = [j.azan && `azan ${j.azan}`, j.khutba && `khutbah ${j.khutba}`, j.namaz && `namaz ${j.namaz}`].filter(Boolean)
    if (bits.length) parts.push(`Juma${all.length > 1 ? ` ${i + 1}` : ''} ${bits.join(' / ')}`)
  })
  if (item.nightTimings?.sehriEnd) parts.push(`Sehri ${item.nightTimings.sehriEnd}`)
  if (item.nightTimings?.iftar) parts.push(`Iftar ${item.nightTimings.iftar}`)
  return parts.join(' | ')
}


export function QueuesDesk() {
  const [queue, setQueue] = useState<Queue>('requests')
  const [requestStatus, setRequestStatus] = useState('pending')
  const [reportStatus, setReportStatus] = useState('pending')
  const [requests, setRequests] = useState<MosqueRequestRow[]>([])
  const [reports, setReports] = useState<CorrectionRow[]>([])
  const [detailStatus, setDetailStatus] = useState('pending')
  const [details, setDetails] = useState<DetailChangeRow[]>([])
  const [adminStatus, setAdminStatus] = useState('pending')
  const [admins, setAdmins] = useState<AdminRequestRow[]>([])
  const [changeStatus, setChangeStatus] = useState('pending')
  const [changes, setChanges] = useState<AdminChangeRow[]>([])
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [acting, setActing] = useState('')

  const load = async (which = queue, reqStatus = requestStatus, repStatus = reportStatus) => {
    if (which === 'requests') {
      const data = await desk.requests(reqStatus)
      setRequests(data.requests)
    } else if (which === 'admins') {
      const data = await desk.adminRequests(adminStatus)
      setAdmins(data.requests)
    } else if (which === 'changes') {
      const data = await desk.adminChanges(changeStatus)
      setChanges(data.changes)
    } else if (which === 'details') {
      const data = await desk.detailChanges(detailStatus)
      setDetails(data.changes)
    } else {
      const data = await desk.corrections(repStatus)
      setReports(data.corrections)
    }
  }

  useEffect(() => {
    let live = true
    setLoading(true)
    void load()
      .catch((err: unknown) => {
        if (live) setError(err instanceof Error ? err.message : 'Could not load the queue')
      })
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
    }
  }, [queue, requestStatus, reportStatus, detailStatus, adminStatus, changeStatus])

  const act = async (id: string, run: () => Promise<unknown>, done: string) => {
    setActing(id)
    setError('')
    setNotice('')
    try {
      await run()
      await load()
      setNotice(done)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update that item')
    } finally {
      setActing('')
    }
  }

  return (
    <section>
      <header className="page-head">
        <div>
          <p className="eyebrow">Queues</p>
          <h2>Waiting on a decision</h2>
        </div>
      </header>
      <div className="seg">
        <button type="button" className={queue === 'requests' ? 'on' : ''} onClick={() => setQueue('requests')}>
          Add a mosque
        </button>
        <button type="button" className={queue === 'reports' ? 'on' : ''} onClick={() => setQueue('reports')}>
          Corrections
        </button>
        <button type="button" className={queue === 'details' ? 'on' : ''} onClick={() => setQueue('details')}>
          Mosque details
        </button>
        <button type="button" className={queue === 'admins' ? 'on' : ''} onClick={() => setQueue('admins')}>
          Admin requests
        </button>
        <button type="button" className={queue === 'changes' ? 'on' : ''} onClick={() => setQueue('changes')}>
          Admin changes
        </button>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {notice ? <p className="ok">{notice}</p> : null}
      {loading ? <p className="muted">Loading…</p> : null}

      {queue === 'requests' ? (
        <>
          <div className="seg slim">
            {['pending', 'needs_info', 'approved', 'rejected', 'all'].map((status) => (
              <button key={status} type="button" className={requestStatus === status ? 'on' : ''} onClick={() => setRequestStatus(status)}>
                {status === 'needs_info' ? 'needs details' : status}
              </button>
            ))}
          </div>
          <div className="stack">
            {requests.length === 0 && !loading ? <p className="muted">Nothing in this queue.</p> : null}
            {requests.map((item) => (
              <article key={item.id} className="panel">
                <div className="row-head">
                  <h3>{item.name}</h3>
                  <span className="pill">{item.status === 'needs_info' ? 'needs details' : item.status}</span>
                </div>
                <p>{item.address}</p>
                <p className="muted">
                  {[item.area, item.city].filter(Boolean).join(' · ')}
                </p>
                <p className="muted">
                  Call to confirm: {item.ownerName} · {item.ownerMobile}
                  {item.contactRole === 'self' ? ' (the sender)' : ''}
                </p>
                {membersLine(item) ? <p className="muted">{membersLine(item)}</p> : null}
                {item.facilities?.length ? <p className="muted">{item.facilities.join(', ')}</p> : null}
                {timingLine(item) ? <p className="muted">{timingLine(item)}</p> : null}
                {item.notes ? <p>{item.notes}</p> : null}
                <p className="muted">Sent by {item.submittedByName || 'someone'} {item.submittedByMobile ? `· ${item.submittedByMobile}` : ''}</p>
                {item.infoRequest && (item.status === 'pending' || item.status === 'needs_info') ? (
                  <p className="muted">
                    Asked for: {item.infoRequest.topics.map((topic) => TOPIC_WORDS[topic] || topic).join(', ') || 'other details'}
                    {item.infoRequest.note ? ` · “${item.infoRequest.note}”` : ''}
                    {item.status === 'pending' && item.infoRequest.answeredAt ? ' · The sender added the details.' : ''}
                  </p>
                ) : null}
                {item.status === 'pending' || item.status === 'needs_info' ? (
                  <div className="actions">
                    <input
                      value={notes[item.id] || ''}
                      onChange={(e) => setNotes((prev) => ({ ...prev, [item.id]: e.target.value }))}
                      placeholder="Note for the record"
                    />
                    <button
                      type="button"
                      className="solid slim"
                      disabled={acting === item.id}
                      onClick={() => void act(item.id, () => desk.approveRequest(item.id, notes[item.id] || ''), 'Mosque created. It shows in the app now, unless it has no map location yet.')}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="ghost dark slim"
                      disabled={acting === item.id}
                      onClick={() => void act(item.id, () => desk.rejectRequest(item.id, notes[item.id] || ''), 'Request rejected.')}
                    >
                      Reject
                    </button>
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        </>
      ) : queue === 'admins' ? (
        <>
          <p className="muted">
            People who said "I manage a mosque" in the app. Call the mosque's listed number to confirm before approving.
            Approving makes them an admin of that mosque straight away.
          </p>
          <div className="seg slim">
            {['pending', 'approved', 'rejected'].map((status) => (
              <button key={status} type="button" className={adminStatus === status ? 'on' : ''} onClick={() => setAdminStatus(status)}>
                {status}
              </button>
            ))}
          </div>
          <div className="stack">
            {admins.length === 0 && !loading ? <p className="muted">Nothing in this queue.</p> : null}
            {admins.map((item) => (
              <article key={item.id} className="panel">
                <div className="row-head">
                  <h3>{item.contactName || item.user.name || 'Someone'}</h3>
                  <span className="pill">{item.status}</span>
                </div>
                <p>
                  <a href={`tel:${item.contactMobile}`}>{item.contactMobile || 'No mobile'}</a> ·{' '}
                  {ROLE_AT_MOSQUE[item.roleAtMosque] ?? 'Other'} at <strong>{item.mosque.name}</strong>
                </p>
                {item.user.mobile && item.user.mobile !== item.contactMobile ? (
                  <p className="muted">Signed in with {item.user.mobile}</p>
                ) : null}
                <p className="muted">{[item.mosque.address, item.mosque.city].filter(Boolean).join(' · ')}</p>
                <p>
                  {item.mosque.phone ? (
                    <>
                      Mosque's listed phone: <a href={`tel:${item.mosque.phone}`}>{item.mosque.phone}</a>
                    </>
                  ) : (
                    <span className="muted">This mosque has no listed phone. Verify another way.</span>
                  )}
                </p>
                {item.note ? <p>“{item.note}”</p> : null}
                {item.reviewNote ? <p className="muted">Note: {item.reviewNote}</p> : null}
                {item.status === 'pending' ? (
                  <div className="actions">
                    <input
                      value={notes[item.id] || ''}
                      onChange={(e) => setNotes((prev) => ({ ...prev, [item.id]: e.target.value }))}
                      placeholder="Reason (sent to them if you reject)"
                    />
                    <button
                      type="button"
                      className="solid slim"
                      disabled={acting === item.id}
                      onClick={() =>
                        void act(item.id, () => desk.reviewAdminRequest(item.id, 'approve', notes[item.id] || ''), `${item.contactName || item.user.name} is now an admin of ${item.mosque.name}.`)
                      }
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="ghost dark slim"
                      disabled={acting === item.id}
                      onClick={() => void act(item.id, () => desk.reviewAdminRequest(item.id, 'reject', notes[item.id] || ''), 'Request rejected.')}
                    >
                      Reject
                    </button>
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        </>
      ) : queue === 'changes' ? (
        <>
          <p className="muted">
            Mosque admins asking to step down, or to move their login to a new mobile number. For a number change, call both
            numbers first. Approving changes the login straight away; their password stays the same.
          </p>
          <div className="seg slim">
            {['pending', 'approved', 'rejected'].map((status) => (
              <button key={status} type="button" className={changeStatus === status ? 'on' : ''} onClick={() => setChangeStatus(status)}>
                {status}
              </button>
            ))}
          </div>
          <div className="stack">
            {changes.length === 0 && !loading ? <p className="muted">Nothing in this queue.</p> : null}
            {changes.map((item) => (
              <article key={item.id} className="panel">
                <div className="row-head">
                  <h3>{item.user.name || 'Someone'}</h3>
                  <span className="pill">{item.kind === 'step_down' ? 'Step down' : 'New number'} · {item.status}</span>
                </div>
                {item.kind === 'step_down' ? (
                  <p>
                    Wants to stop being an admin of <strong>{item.mosque?.name || 'a mosque'}</strong> ·{' '}
                    <a href={`tel:${item.user.mobile}`}>{item.user.mobile || 'No mobile'}</a>
                  </p>
                ) : (
                  <p>
                    Move login from <a href={`tel:${item.oldMobile}`}>{item.oldMobile || '—'}</a> to{' '}
                    <a href={`tel:${item.newMobile}`}>{item.newMobile}</a>
                  </p>
                )}
                {item.note ? <p>“{item.note}”</p> : null}
                {item.reviewNote ? <p className="muted">Note: {item.reviewNote}</p> : null}
                {item.status === 'pending' ? (
                  <div className="actions">
                    <input
                      value={notes[item.id] || ''}
                      onChange={(e) => setNotes((prev) => ({ ...prev, [item.id]: e.target.value }))}
                      placeholder="Note (sent to them)"
                    />
                    <button
                      type="button"
                      className="solid slim"
                      disabled={acting === item.id}
                      onClick={() =>
                        void act(
                          item.id,
                          () => desk.reviewAdminChange(item.id, 'approve', notes[item.id] || ''),
                          item.kind === 'step_down'
                            ? `${item.user.name} is no longer an admin of ${item.mosque?.name || 'the mosque'}.`
                            : `${item.user.name} now signs in with ${item.newMobile}.`,
                        )
                      }
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="ghost dark slim"
                      disabled={acting === item.id}
                      onClick={() => void act(item.id, () => desk.reviewAdminChange(item.id, 'reject', notes[item.id] || ''), 'Request rejected.')}
                    >
                      Reject
                    </button>
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        </>
      ) : queue === 'details' ? (
        <>
          <p className="muted">
            Name, address, phone and location edits by mosque admins wait here. Call the mosque's listed number if a change
            looks unusual.
          </p>
          <div className="seg slim">
            {['pending', 'approved', 'rejected'].map((status) => (
              <button key={status} type="button" className={detailStatus === status ? 'on' : ''} onClick={() => setDetailStatus(status)}>
                {status}
              </button>
            ))}
          </div>
          <div className="stack">
            {details.length === 0 && !loading ? <p className="muted">Nothing in this queue.</p> : null}
            {details.map((item) => (
              <DetailChangeCard
                key={item.id}
                item={item}
                busy={acting === item.id}
                onApprove={() => void act(item.id, () => desk.reviewDetailChange(item.id, 'approve'), 'Change approved and live.')}
                onReject={() => void act(item.id, () => desk.reviewDetailChange(item.id, 'reject'), 'Change rejected.')}
              />
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="seg slim">
            {['pending', 'fixed', 'dismissed'].map((status) => (
              <button key={status} type="button" className={reportStatus === status ? 'on' : ''} onClick={() => setReportStatus(status)}>
                {status}
              </button>
            ))}
          </div>
          <div className="stack">
            {reports.length === 0 && !loading ? <p className="muted">Nothing in this queue.</p> : null}
            {reports.map((item) => (
              <article key={item.id} className="panel">
                <div className="row-head">
                  <h3>{item.mosqueName}</h3>
                  <span className="pill">{item.status}</span>
                </div>
                <p>
                  {item.topic}
                  {item.prayer ? ` · ${item.prayer}` : ''}
                </p>
                {item.suggestion ? <p>{item.suggestion}</p> : null}
                {item.note ? <p className="muted">{item.note}</p> : null}
                <p className="muted">From {item.reporterName || 'a follower'}</p>
                {item.status === 'pending' ? (
                  <div className="actions">
                    <button
                      type="button"
                      className="solid slim"
                      disabled={acting === item.id}
                      onClick={() => void act(item.id, () => desk.resolveCorrection(item.id, 'fixed'), 'Marked fixed.')}
                    >
                      Mark fixed
                    </button>
                    <button
                      type="button"
                      className="ghost dark slim"
                      disabled={acting === item.id}
                      onClick={() => void act(item.id, () => desk.resolveCorrection(item.id, 'dismissed'), 'Dismissed.')}
                    >
                      Dismiss
                    </button>
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
