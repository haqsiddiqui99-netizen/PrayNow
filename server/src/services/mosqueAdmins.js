import { randomUUID } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { defaultPermissions, savedPermissions } from './mosquePermissions.js'
import { COMMITTEE_ROLES, resolveMosqueDbId } from './mosques.js'

/** What a mosque admin is at their mosque. It fills in their first permissions; the switches decide. */
export const ADMIN_ROLES = ['imam', 'moazzin', ...COMMITTEE_ROLES, 'other']

/** One role or several separated by commas, each once and in the usual order. '' when any of them is unknown. */
export function cleanRoles(value) {
  const picked = typeof value === 'string' ? value.split(',').map((role) => role.trim()) : []
  return picked.every((role) => ADMIN_ROLES.includes(role)) ? ADMIN_ROLES.filter((role) => picked.includes(role)).join(',') : ''
}

/** Database ids of mosques somebody looks after: one, or all of them. */
export async function mosquesWithAdmin(client, dbId = null) {
  const { rows } = await client.query(
    `SELECT DISTINCT a.mosque_id FROM mosque_assignments a INNER JOIN users u ON u.id = a.user_id
     WHERE u.is_active = TRUE${dbId ? ' AND a.mosque_id = $1' : ''}`,
    dbId ? [dbId] : [],
  )
  return new Set(rows.map((row) => String(row.mosque_id)))
}

const MAX_ADMINS = 20

/** "I manage a mosque" requests use their own, older role names. */
export function adminRoleFromRequest(role) {
  if (role === 'muezzin') return 'moazzin'
  if (role === 'committee') return 'member'
  return ADMIN_ROLES.includes(role) ? role : 'other'
}

export function tenDigits(value) {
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

  if (list.filter((row) => row?.isMain === true).length > 1) return { error: 'A mosque can have only one main admin', status: 400 }

  const clean = []
  for (const [index, row] of list.entries()) {
    const bad = (field, error, status = 400) => ({ error, status, index, field })
    const name = String(row?.fullName || '').trim().slice(0, 120)
    const mobile = tenDigits(row?.mobile)
    const password = String(row?.password || '').trim()
    if (!name) return bad('name', 'Enter their full name')
    if (mobile.length !== 10) return bad('mobile', 'Enter a 10-digit mobile number')
    const role = cleanRoles(row?.role)
    if (!role) return bad('role', 'Choose their role')
    if (password.length < 6) return bad('password', 'Password must be at least 6 characters')
    if (clean.some((c) => c.mobile === mobile)) return bad('mobile', 'This mobile number is used twice')
    const { rows: existing } = await client.query(`SELECT id FROM users WHERE mobile = $1`, [mobile])
    if (existing.length) return bad('mobile', 'Mobile number already registered', 409)
    clean.push({
      name, mobile, role, isMain: row.isMain === true, hash: await bcrypt.hash(password, 10),
      permissions: savedPermissions(Array.isArray(row.permissions) ? row.permissions : defaultPermissions(role)),
    })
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
        if (row.isMain) await client.query('UPDATE mosque_assignments SET is_main = FALSE WHERE mosque_id = $1', [mosqueDbId])
        await client.query(
          `INSERT INTO mosque_assignments (user_id, mosque_id, role_at_mosque, permissions, is_main) VALUES ($1, $2, $3, $4, $5)`,
          [id, mosqueDbId, row.role, row.permissions, row.isMain],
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
