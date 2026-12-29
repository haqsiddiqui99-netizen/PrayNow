import { randomUUID } from 'node:crypto'
import { adminRoleFromRequest } from './mosqueAdmins.js'
import { TEAM_PERMISSIONS, defaultPermissions, savedPermissions } from './mosquePermissions.js'
import { notifyUsers } from './notifications.js'

export const ROLES_AT_MOSQUE = ['imam', 'committee', 'muezzin', 'other']

const SELECT_REQUESTS = `
  SELECT r.id, r.status, r.role_at_mosque, r.note, r.review_note, r.created_at, r.reviewed_at,
         r.contact_name, r.contact_mobile,
         COALESCE(m.legacy_id::text, m.id::text) AS public_mosque_id, m.name AS mosque_name,
         m.address AS mosque_address, m.city AS mosque_city, m.phone AS mosque_phone,
         u.id AS user_id, u.full_name AS user_name, u.mobile AS user_mobile, u.role AS user_role
  FROM mosque_admin_requests r
  INNER JOIN mosques m ON m.id = r.mosque_id
  INNER JOIN users u ON u.id = r.user_id`

export function requestFromRow(row) {
  return {
    id: String(row.id),
    status: row.status,
    roleAtMosque: row.role_at_mosque || 'other',
    note: row.note || '',
    reviewNote: row.review_note || '',
    contactName: row.contact_name || row.user_name || '',
    contactMobile: row.contact_mobile || row.user_mobile || '',
    mosque: {
      id: String(row.public_mosque_id),
      name: row.mosque_name || '',
      address: row.mosque_address || '',
      city: row.mosque_city || '',
      phone: row.mosque_phone || '',
    },
    user: { id: String(row.user_id), name: row.user_name || '', mobile: row.user_mobile || '', role: row.user_role },
    createdAt: new Date(row.created_at).toISOString(),
    reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null,
  }
}

export async function latestRequestFor(client, userId) {
  const { rows } = await client.query(`${SELECT_REQUESTS} WHERE r.user_id = $1 ORDER BY r.created_at DESC LIMIT 1`, [userId])
  return rows[0] ? requestFromRow(rows[0]) : null
}

export async function listRequests(client, status) {
  const where = status === 'all' ? '' : 'WHERE r.status = $1'
  const { rows } = await client.query(
    `${SELECT_REQUESTS} ${where} ORDER BY r.created_at DESC LIMIT 200`,
    status === 'all' ? [] : [status],
  )
  return rows.map(requestFromRow)
}

async function ownerIds(client) {
  const { rows } = await client.query(`SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE`)
  return rows.map((r) => r.id)
}

async function tell(client, userIds, mosqueDbId, title, body) {
  try {
    await notifyUsers(client, userIds, mosqueDbId, { type: 'announcement', title: title.slice(0, 255), body: body.slice(0, 500) })
  } catch (err) {
    console.warn('[notify] admin request alert failed', err instanceof Error ? err.message : err)
  }
}

/** Files a request, or explains why not (already waiting, or already an admin there). */
export async function createRequest(client, { user, mosqueDbId, roleAtMosque, note, contactName, contactMobile }) {
  const name = String(contactName || '').trim().slice(0, 120)
  const mobile = String(contactMobile || '').replace(/[^\d+]/g, '').slice(0, 16)
  if (name.length < 2) return { error: 'Enter your full name.', status: 400 }
  if (mobile.replace(/\D/g, '').length < 10) return { error: 'Enter a 10-digit mobile number we can call.', status: 400 }
  const { rows: waiting } = await client.query(
    `SELECT 1 FROM mosque_admin_requests WHERE user_id = $1 AND status = 'pending' LIMIT 1`,
    [user.id],
  )
  if (waiting.length) return { error: 'You already have a request waiting. We will let you know once it is checked.', status: 409 }
  const { rows: assigned } = await client.query(
    `SELECT 1 FROM mosque_assignments WHERE user_id = $1 AND mosque_id = $2 LIMIT 1`,
    [user.id, mosqueDbId],
  )
  if (assigned.length) return { error: 'You are already an admin of this mosque.', status: 409 }

  const id = randomUUID()
  await client.query(
    `INSERT INTO mosque_admin_requests (id, user_id, mosque_id, role_at_mosque, note, contact_name, contact_mobile)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      id,
      user.id,
      mosqueDbId,
      ROLES_AT_MOSQUE.includes(roleAtMosque) ? roleAtMosque : 'other',
      String(note || '').trim().slice(0, 500),
      name,
      mobile,
    ],
  )
  const { rows: mosque } = await client.query(`SELECT name FROM mosques WHERE id = $1`, [mosqueDbId])
  await tell(
    client,
    await ownerIds(client),
    mosqueDbId,
    `New admin request: ${mosque[0]?.name || 'a mosque'}`,
    `${name} (${mobile}) says they manage this mosque. Verify before approving.`,
  )
  return { request: await latestRequestFor(client, user.id) }
}

/** Approving assigns the mosque and makes an everyday user a mosque admin. */
export async function reviewRequest(client, id, approve, reviewerId, reviewNote) {
  const { rows } = await client.query(
    `SELECT id, user_id, mosque_id, role_at_mosque, status FROM mosque_admin_requests WHERE id = $1`,
    [id],
  )
  const row = rows[0]
  if (!row) return { error: 'Request not found', status: 404 }
  if (row.status !== 'pending') return { error: 'This request was already decided', status: 409 }
  const note = String(reviewNote || '').trim().slice(0, 500)

  await client.query('BEGIN')
  try {
    await client.query(
      `UPDATE mosque_admin_requests SET status = $2, review_note = $3, reviewed_by = $4, reviewed_at = NOW() WHERE id = $1`,
      [id, approve ? 'approved' : 'rejected', note, reviewerId],
    )
    if (approve) {
      const role = adminRoleFromRequest(row.role_at_mosque)
      const { rows: others } = await client.query('SELECT 1 FROM mosque_assignments WHERE mosque_id = $1 LIMIT 1', [row.mosque_id])
      // A mosque's first admin runs everything except Donations, which the app owner turns on.
      const permissions = others.length ? defaultPermissions(role) : TEAM_PERMISSIONS
      await client.query(
        `INSERT INTO mosque_assignments (user_id, mosque_id, role_at_mosque, permissions) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
        [row.user_id, row.mosque_id, role, savedPermissions(permissions)],
      )
      await client.query(
        `UPDATE users SET role = 'mosque_manager', updated_at = NOW() WHERE id = $1 AND role = 'app_user'`,
        [row.user_id],
      )
    }
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  }

  const { rows: mosque } = await client.query(`SELECT name FROM mosques WHERE id = $1`, [row.mosque_id])
  const name = mosque[0]?.name || 'the mosque'
  await tell(
    client,
    [row.user_id],
    row.mosque_id,
    approve ? `You are now an admin of ${name}` : `Admin request for ${name} not approved`,
    approve ? 'Open PrayNow to find the My mosque tab.' : note || 'We could not verify the request. You can send a new one.',
  )
  const { rows: updated } = await client.query(`${SELECT_REQUESTS} WHERE r.id = $1`, [id])
  return { request: requestFromRow(updated[0]) }
}
