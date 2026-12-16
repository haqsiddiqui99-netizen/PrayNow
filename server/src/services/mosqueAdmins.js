import { randomUUID } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { COMMITTEE_ROLES, resolveMosqueDbId } from './mosques.js'

/** What a mosque admin is at their mosque. It is a label only: every mosque admin has the same access. */
export const ADMIN_ROLES = ['imam', 'moazzin', ...COMMITTEE_ROLES, 'other']

const MAX_ADMINS = 20

/** "I manage a mosque" requests use their own, older role names. */
export function adminRoleFromRequest(role) {
  if (role === 'muezzin') return 'moazzin'
  if (role === 'committee') return 'member'
  return ADMIN_ROLES.includes(role) ? role : 'other'
}

function tenDigits(value) {
  const digits = String(value || '').replace(/\D/g, '')
  return digits.length > 10 ? digits.slice(-10) : digits
}

/**
 * Creates one or more admins for the same mosques: all of them, or none if any row has a problem.
 * A row problem comes back with its `index` and `field`, so the form can point at it.
 */
export async function createMosqueAdmins(client, { mosqueIds, admins }) {
  const list = Array.isArray(admins) ? admins : []
  if (!list.length) return { error: 'Add at least one admin', status: 400 }
  if (list.length > MAX_ADMINS) return { error: `Add up to ${MAX_ADMINS} admins at a time`, status: 400 }

  const mosqueDbIds = []
  for (const id of Array.isArray(mosqueIds) ? mosqueIds : []) {
    const dbId = await resolveMosqueDbId(client, id)
    if (!dbId) return { error: 'Mosque not found', status: 404 }
    if (!mosqueDbIds.includes(dbId)) mosqueDbIds.push(dbId)
  }
  if (!mosqueDbIds.length) return { error: 'Choose at least one mosque', status: 400 }

  const clean = []
  for (const [index, row] of list.entries()) {
    const bad = (field, error, status = 400) => ({ error, status, index, field })
    const name = String(row?.fullName || '').trim().slice(0, 120)
    const mobile = tenDigits(row?.mobile)
    const password = String(row?.password || '').trim()
    if (!name) return bad('name', 'Enter their full name')
    if (mobile.length !== 10) return bad('mobile', 'Enter a 10-digit mobile number')
    if (!ADMIN_ROLES.includes(row?.role)) return bad('role', 'Choose their role')
    if (password.length < 6) return bad('password', 'Password must be at least 6 characters')
    if (clean.some((c) => c.mobile === mobile)) return bad('mobile', 'This mobile number is used twice')
    const { rows: existing } = await client.query(`SELECT id FROM users WHERE mobile = $1`, [mobile])
    if (existing.length) return bad('mobile', 'Mobile number already registered', 409)
    clean.push({ name, mobile, role: row.role, hash: await bcrypt.hash(password, 10) })
  }

  const created = []
  await client.query('BEGIN')
  try {
    for (const row of clean) {
      const id = randomUUID()
      await client.query(
        `INSERT INTO users (id, email, password_hash, full_name, mobile, role)
         VALUES ($1, $2, $3, $4, $5, 'mosque_manager')`,
        [id, `manager_${row.mobile}@app.praynow.local`, row.hash, row.name, row.mobile],
      )
      for (const mosqueDbId of mosqueDbIds) {
        await client.query(
          `INSERT INTO mosque_assignments (user_id, mosque_id, role_at_mosque) VALUES ($1, $2, $3)`,
          [id, mosqueDbId, row.role],
        )
      }
      created.push({ id, fullName: row.name, mobile: row.mobile, role: row.role })
    }
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK')
    if (err?.code === '23505') return { error: 'Mobile number already registered', status: 409 }
    throw err
  }
  return { admins: created }
}

export async function setAdminRole(client, { userId, mosqueId, role }) {
  if (!ADMIN_ROLES.includes(role)) return { error: 'Choose their role', status: 400 }
  const mosqueDbId = await resolveMosqueDbId(client, mosqueId)
  if (!mosqueDbId) return { error: 'Mosque not found', status: 404 }
  const { rows } = await client.query(
    `UPDATE mosque_assignments SET role_at_mosque = $3 WHERE user_id = $1 AND mosque_id = $2 RETURNING user_id`,
    [userId, mosqueDbId, role],
  )
  if (!rows.length) return { error: 'This person is not an admin of this mosque', status: 404 }
  return { ok: true, role }
}
