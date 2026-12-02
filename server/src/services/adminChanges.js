import { randomUUID } from 'node:crypto'
import { notifyUsers } from './notifications.js'

export const CHANGE_KINDS = ['step_down', 'change_mobile']

const SELECT_CHANGES = `
  SELECT c.id, c.kind, c.status, c.old_mobile, c.new_mobile, c.note, c.review_note, c.created_at, c.reviewed_at,
         c.mosque_id AS mosque_db_id,
         COALESCE(m.legacy_id::text, m.id::text) AS public_mosque_id, m.name AS mosque_name,
         u.id AS user_id, u.full_name AS user_name, u.mobile AS user_mobile, u.role AS user_role
  FROM mosque_admin_changes c
  INNER JOIN users u ON u.id = c.user_id
  LEFT JOIN mosques m ON m.id = c.mosque_id`

function changeFromRow(row) {
  return {
    id: String(row.id),
    kind: row.kind,
    status: row.status,
    oldMobile: row.old_mobile || '',
    newMobile: row.new_mobile || '',
    note: row.note || '',
    reviewNote: row.review_note || '',
    mosque: row.mosque_db_id ? { id: String(row.public_mosque_id), name: row.mosque_name || '' } : null,
    user: { id: String(row.user_id), name: row.user_name || '', mobile: row.user_mobile || '', role: row.user_role },
    createdAt: new Date(row.created_at).toISOString(),
    reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null,
  }
}

export function normalizeMobile(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '')
  if (digits.length < 10 || digits.length > 15) return null
  return digits
}

/** The caller's requests from the last 30 days, newest first, so the app can show waiting and decided ones. */
export async function changesFor(client, userId) {
  const { rows } = await client.query(
    `${SELECT_CHANGES} WHERE c.user_id = $1 AND c.created_at > NOW() - INTERVAL '30 days' ORDER BY c.created_at DESC LIMIT 20`,
    [userId],
  )
  return rows.map(changeFromRow)
}

export async function listChanges(client, status) {
  const where = status === 'all' ? '' : 'WHERE c.status = $1'
  const { rows } = await client.query(
    `${SELECT_CHANGES} ${where} ORDER BY c.created_at DESC LIMIT 200`,
    status === 'all' ? [] : [status],
  )
  return rows.map(changeFromRow)
}

async function ownerIds(client) {
  const { rows } = await client.query(`SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE`)
  return rows.map((r) => r.id)
}

export async function tell(client, userIds, mosqueDbId, title, body) {
  try {
    await notifyUsers(client, userIds, mosqueDbId, { type: 'announcement', title: title.slice(0, 255), body: body.slice(0, 500) })
  } catch (err) {
    console.warn('[notify] admin change alert failed', err instanceof Error ? err.message : err)
  }
}

async function mobileTaken(client, mobile, exceptUserId) {
  const { rows } = await client.query(`SELECT 1 FROM users WHERE mobile = $1 AND id <> $2 LIMIT 1`, [mobile, exceptUserId])
  return rows.length > 0
}

/** Files a step-down or number-change request, or explains why not. */
export async function createChange(client, { user, kind, mosqueDbId, newMobile, note }) {
  if (!CHANGE_KINDS.includes(kind)) return { error: 'Unknown request', status: 400 }
  const cleanNote = String(note || '').trim().slice(0, 500)
  const { rows: waiting } = await client.query(
    `SELECT 1 FROM mosque_admin_changes WHERE user_id = $1 AND kind = $2 AND status = 'pending' LIMIT 1`,
    [user.id, kind],
  )
  if (waiting.length) return { error: 'You already have this request waiting. We will let you know once it is checked.', status: 409 }

  let mobile = ''
  let mosqueName = ''
  if (kind === 'step_down') {
    const { rows } = await client.query(
      `SELECT m.name FROM mosque_assignments a INNER JOIN mosques m ON m.id = a.mosque_id
       WHERE a.user_id = $1 AND a.mosque_id = $2`,
      [user.id, mosqueDbId],
    )
    if (!rows.length) return { error: 'You are not an admin of this mosque.', status: 400 }
    mosqueName = rows[0].name
  } else {
    mobile = normalizeMobile(newMobile)
    if (!mobile) return { error: 'Enter a valid 10-digit mobile number.', status: 400 }
    if (mobile === String(user.mobile || '')) return { error: 'This is already your login number.', status: 400 }
    if (await mobileTaken(client, mobile, user.id)) {
      return { error: 'Another PrayNow account already uses this number.', status: 409 }
    }
  }

  await client.query(
    `INSERT INTO mosque_admin_changes (id, user_id, kind, mosque_id, old_mobile, new_mobile, note)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [randomUUID(), user.id, kind, kind === 'step_down' ? mosqueDbId : null, user.mobile || '', mobile, cleanNote],
  )
  await tell(
    client,
    await ownerIds(client),
    kind === 'step_down' ? mosqueDbId : null,
    kind === 'step_down' ? `Admin wants to step down: ${mosqueName}` : 'Admin wants a new login number',
    kind === 'step_down'
      ? `${user.full_name} (${user.mobile || '—'}) asked to stop being an admin of ${mosqueName}.`
      : `${user.full_name} asked to move their login from ${user.mobile || '—'} to ${mobile}. Call both numbers before approving.`,
  )
  return { changes: await changesFor(client, user.id) }
}

/** Removes one mosque from an admin. Someone left with no mosque goes back to being an everyday user. */
export async function unassignMosque(client, userId, mosqueDbId) {
  await client.query(`DELETE FROM mosque_assignments WHERE user_id = $1 AND mosque_id = $2`, [userId, mosqueDbId])
  const { rows } = await client.query(`SELECT 1 FROM mosque_assignments WHERE user_id = $1 LIMIT 1`, [userId])
  if (!rows.length) {
    await client.query(
      `UPDATE users SET role = 'app_user', updated_at = NOW() WHERE id = $1 AND role = 'mosque_manager'`,
      [userId],
    )
  }
}

export async function reviewChange(client, id, approve, reviewerId, reviewNote) {
  const { rows } = await client.query(
    `SELECT id, user_id, kind, mosque_id, new_mobile, status FROM mosque_admin_changes WHERE id = $1`,
    [id],
  )
  const row = rows[0]
  if (!row) return { error: 'Request not found', status: 404 }
  if (row.status !== 'pending') return { error: 'This request was already decided', status: 409 }
  const note = String(reviewNote || '').trim().slice(0, 500)
  if (approve && row.kind === 'change_mobile' && (await mobileTaken(client, row.new_mobile, row.user_id))) {
    return { error: 'Another account took this number in the meantime. Reject this request.', status: 409 }
  }

  await client.query('BEGIN')
  try {
    await client.query(
      `UPDATE mosque_admin_changes SET status = $2, review_note = $3, reviewed_by = $4, reviewed_at = NOW() WHERE id = $1`,
      [id, approve ? 'approved' : 'rejected', note, reviewerId],
    )
    if (approve && row.kind === 'step_down') await unassignMosque(client, row.user_id, row.mosque_id)
    if (approve && row.kind === 'change_mobile') {
      const { rows: current } = await client.query(`SELECT email FROM users WHERE id = $1`, [row.user_id])
      // Accounts made in the app carry the number in their placeholder email too.
      const email = /^user_\d+@app\.praynow\.local$/.test(current[0]?.email || '')
        ? `user_${row.new_mobile}@app.praynow.local`
        : current[0]?.email
      await client.query(`UPDATE users SET mobile = $2, email = $3, updated_at = NOW() WHERE id = $1`, [
        row.user_id,
        row.new_mobile,
        email,
      ])
    }
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  }

  let title
  let body
  if (row.kind === 'step_down') {
    const { rows: mosque } = await client.query(`SELECT name FROM mosques WHERE id = $1`, [row.mosque_id])
    const name = mosque[0]?.name || 'the mosque'
    title = approve ? `You are no longer an admin of ${name}` : `Step-down request for ${name} not approved`
    body = approve ? note || 'Thank you for looking after the mosque.' : note || 'Contact the PrayNow team if you still want to step down.'
  } else {
    title = approve ? 'Your login number has changed' : 'Login number change not approved'
    body = approve
      ? `Sign in with ${row.new_mobile} and your current password from now on.`
      : note || 'We could not verify the new number. You can send a new request.'
  }
  await tell(client, [row.user_id], row.kind === 'step_down' ? row.mosque_id : null, title, body)
  const { rows: updated } = await client.query(`${SELECT_CHANGES} WHERE c.id = $1`, [id])
  return { change: changeFromRow(updated[0]) }
}
