import { randomUUID } from 'node:crypto'
import { notifyUsers } from './notifications.js'

/** Fields a mosque admin can only change with the app owner's approval. */
export const LOCKED_FIELDS = ['name', 'address', 'phone', 'lat', 'lng']

function cleanValue(field, value) {
  if (field === 'lat' || field === 'lng') {
    const n = Number(value)
    return Number.isFinite(n) ? n : null
  }
  const text = String(value ?? '').trim()
  return field === 'phone' ? text.slice(0, 64) : text.slice(0, 255)
}

function sameValue(field, a, b) {
  if (field === 'lat' || field === 'lng') return Math.abs(Number(a) - Number(b)) < 0.000001
  return String(a ?? '').trim() === String(b ?? '').trim()
}

/** The locked fields in `body` that would actually change `current`, cleaned. Empty values are ignored. */
export function lockedEdits(current, body) {
  const edits = {}
  for (const field of LOCKED_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(body || {}, field)) continue
    const next = cleanValue(field, body[field])
    if (next === null || next === '') continue
    if (!sameValue(field, current?.[field], next)) edits[field] = next
  }
  return edits
}

function parseChanges(value) {
  if (value && typeof value === 'object') return value
  try {
    return JSON.parse(String(value || '{}'))
  } catch {
    return {}
  }
}

/** Saves the edits for review (merged into any change already waiting for this mosque) and tells the owners. */
export async function queueDetailChange(client, mosqueDbId, userId, edits) {
  const { rows: waiting } = await client.query(
    `SELECT id, changes FROM mosque_detail_changes WHERE mosque_id = $1 AND status = 'pending' LIMIT 1`,
    [mosqueDbId],
  )
  if (waiting[0]) {
    const merged = { ...parseChanges(waiting[0].changes), ...edits }
    await client.query(
      `UPDATE mosque_detail_changes SET changes = $2, requested_by = $3, created_at = NOW() WHERE id = $1`,
      [waiting[0].id, JSON.stringify(merged), userId],
    )
  } else {
    await client.query(
      `INSERT INTO mosque_detail_changes (id, mosque_id, requested_by, changes) VALUES ($1, $2, $3, $4)`,
      [randomUUID(), mosqueDbId, userId, JSON.stringify(edits)],
    )
  }
  try {
    const { rows: mosque } = await client.query(`SELECT name FROM mosques WHERE id = $1`, [mosqueDbId])
    const { rows: owners } = await client.query(`SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE`)
    await notifyUsers(client, owners.map((r) => r.id), mosqueDbId, {
      type: 'announcement',
      title: `Detail change to review: ${mosque[0]?.name || 'a mosque'}`.slice(0, 255),
      body: `Asked to change ${Object.keys(edits).join(', ')}.`,
    })
  } catch (err) {
    console.warn('[notify] detail change alert failed', err instanceof Error ? err.message : err)
  }
}

export async function listDetailChanges(client, status = 'pending') {
  const { rows } = await client.query(
    `SELECT d.id, d.changes, d.status, d.created_at, d.reviewed_at,
            COALESCE(m.legacy_id::text, m.id::text) AS public_id,
            m.name, m.address, m.phone, m.lat, m.lng, m.city,
            u.full_name AS requester_name, u.mobile AS requester_mobile
     FROM mosque_detail_changes d
     INNER JOIN mosques m ON m.id = d.mosque_id
     LEFT JOIN users u ON u.id = d.requested_by
     WHERE d.status = $1
     ORDER BY d.created_at DESC LIMIT 200`,
    [status],
  )
  return rows.map((row) => ({
    id: String(row.id),
    mosqueId: String(row.public_id),
    city: row.city || '',
    status: row.status,
    requester: row.requester_name || '',
    requesterMobile: row.requester_mobile || '',
    current: { name: row.name, address: row.address, phone: row.phone || '', lat: row.lat, lng: row.lng },
    changes: parseChanges(row.changes),
    createdAt: new Date(row.created_at).toISOString(),
    reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null,
  }))
}

export async function applyDetailChange(client, id, approve, reviewerId) {
  const { rows } = await client.query(`SELECT id, mosque_id, changes, status FROM mosque_detail_changes WHERE id = $1`, [id])
  const row = rows[0]
  if (!row) return { error: 'Change not found', status: 404 }
  if (row.status !== 'pending') return { error: 'This change was already reviewed' }
  if (approve) {
    const changes = parseChanges(row.changes)
    const fields = LOCKED_FIELDS.filter((field) => Object.prototype.hasOwnProperty.call(changes, field))
    if (fields.length) {
      const sets = fields.map((field, i) => `${field} = $${i + 2}`)
      await client.query(
        `UPDATE mosques SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1`,
        [row.mosque_id, ...fields.map((field) => cleanValue(field, changes[field]))],
      )
    }
  }
  await client.query(
    `UPDATE mosque_detail_changes SET status = $2, reviewed_by = $3, reviewed_at = NOW() WHERE id = $1`,
    [id, approve ? 'approved' : 'rejected', reviewerId],
  )
  return { ok: true, status: approve ? 'approved' : 'rejected' }
}
