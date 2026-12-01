import type { DetailChangeRow } from '../api'

const FIELDS: Array<{ key: 'name' | 'address' | 'phone' | 'location'; label: string }> = [
  { key: 'name', label: 'Name' },
  { key: 'address', label: 'Address' },
  { key: 'phone', label: 'Phone' },
  { key: 'location', label: 'Location' },
]

function place(lat: unknown, lng: unknown) {
  const a = Number(lat)
  const b = Number(lng)
  return Number.isFinite(a) && Number.isFinite(b) && (a !== 0 || b !== 0) ? `${a.toFixed(5)}, ${b.toFixed(5)}` : '—'
}

function rowsOf(item: DetailChangeRow) {
  const out: Array<{ label: string; was: string; next: string; map?: string }> = []
  for (const field of FIELDS) {
    if (field.key === 'location') {
      if (item.changes.lat == null && item.changes.lng == null) continue
      const lat = item.changes.lat ?? item.current.lat
      const lng = item.changes.lng ?? item.current.lng
      out.push({
        label: field.label,
        was: place(item.current.lat, item.current.lng),
        next: place(lat, lng),
        map: `https://www.google.com/maps?q=${lat},${lng}`,
      })
      continue
    }
    const next = item.changes[field.key]
    if (next == null) continue
    out.push({ label: field.label, was: String(item.current[field.key] || '—'), next: String(next) })
  }
  return out
}

/** One mosque admin's waiting edit to the details people use to find and trust the mosque. */
export function DetailChangeCard({
  item,
  busy,
  onApprove,
  onReject,
}: {
  item: DetailChangeRow
  busy: boolean
  onApprove: () => void
  onReject: () => void
}) {
  return (
    <article className="panel">
      <div className="row-head">
        <h3>{item.current.name}</h3>
        <span className="pill">{item.status}</span>
      </div>
      <p className="muted">
        {[item.city, `Asked by ${item.requester || 'a mosque admin'}`, item.requesterMobile].filter(Boolean).join(' · ')}
      </p>
      <table className="change-table">
        <tbody>
          {rowsOf(item).map((row) => (
            <tr key={row.label}>
              <th>{row.label}</th>
              <td className="was">{row.was}</td>
              <td>
                {row.next}
                {row.map ? (
                  <>
                    {' '}
                    <a href={row.map} target="_blank" rel="noreferrer">
                      Map
                    </a>
                  </>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {item.status === 'pending' ? (
        <div className="actions">
          <button type="button" className="solid slim" disabled={busy} onClick={onApprove}>
            Approve
          </button>
          <button type="button" className="ghost dark slim" disabled={busy} onClick={onReject}>
            Reject
          </button>
        </div>
      ) : null}
    </article>
  )
}
