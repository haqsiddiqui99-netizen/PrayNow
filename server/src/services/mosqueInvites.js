import { createHash, randomInt, randomUUID } from 'node:crypto'

// No look-alikes (0/O, 1/I/L) so a code read out over the phone is not misheard.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const INVITE_HOURS = 48

export function newInviteCode() {
  const group = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
  return `PN-${group()}-${group()}`
}

/** Case, spaces, dashes and the PN- prefix are ignored, so "pn 7k3q m9xd" matches "PN-7K3Q-M9XD". */
export function hashInviteCode(code) {
  const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^PN(?=[A-Z0-9]{8}$)/, '')
  return createHash('sha256').update(clean).digest('hex')
}

/** Last 10 digits, so +91 and leading zeros don't stop a match. */
export function mobileKey(raw) {
  const digits = String(raw || '').replace(/\D/g, '')
  return digits.length >= 10 ? digits.slice(-10) : ''
}

export function inviteStatus(row, now = Date.now()) {
  if (row.used_at) return 'used'
  if (row.revoked_at) return 'revoked'
  if (new Date(row.expires_at).getTime() <= now) return 'expired'
  return 'pending'
}

const SELECT_INVITES = `
  SELECT i.id, i.mosque_id, i.for_mobile, i.invitee_name, i.expires_at, i.used_at, i.revoked_at, i.created_at,
         COALESCE(m.legacy_id::text, m.id::text) AS public_id, m.name AS mosque_name,
         c.full_name AS created_by_name, u.full_name AS used_by_name
  FROM mosque_invites i
  INNER JOIN mosques m ON m.id = i.mosque_id
  LEFT JOIN users c ON c.id = i.created_by
  LEFT JOIN users u ON u.id = i.used_by`

export function inviteFromRow(row) {
  return {
    id: String(row.id),
    mosqueId: String(row.public_id),
    mosqueName: row.mosque_name || '',
    name: row.invitee_name || '',
    mobile: row.for_mobile || '',
    status: inviteStatus(row),
    createdBy: row.created_by_name || '',
    usedBy: row.used_by_name || '',
    expiresAt: new Date(row.expires_at).toISOString(),
    usedAt: row.used_at ? new Date(row.used_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
  }
}

export async function listInvites(client, mosqueDbId = null) {
  const params = []
  let where = ''
  if (mosqueDbId) {
    params.push(mosqueDbId)
    where = 'WHERE i.mosque_id = $1'
  }
  const { rows } = await client.query(`${SELECT_INVITES} ${where} ORDER BY i.created_at DESC LIMIT 200`, params)
  return rows.map(inviteFromRow)
}

export async function fetchInviteById(client, id) {
  const { rows } = await client.query(`${SELECT_INVITES} WHERE i.id = $1`, [id])
  return rows[0] || null
}

/** Returns `{ error }` or `{ code, invite }`. The plain code is only ever returned here. */
export async function createInvite(client, { mosqueDbId, name, mobile, createdBy }) {
  const forMobile = mobileKey(mobile)
  if (!forMobile) return { error: 'Enter the 10-digit mobile number of the person you verified' }
  const inviteeName = String(name || '').trim().slice(0, 120)
  if (!inviteeName) return { error: "Enter the person's name" }
  const id = randomUUID()
  const expiresAt = new Date(Date.now() + INVITE_HOURS * 60 * 60 * 1000)
  // A clash is astronomically unlikely, but the hash column is unique, so retry rather than fail.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const code = newInviteCode()
    try {
      await client.query(
        `INSERT INTO mosque_invites (id, mosque_id, code_hash, for_mobile, invitee_name, created_by, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [id, mosqueDbId, hashInviteCode(code), forMobile, inviteeName, createdBy, expiresAt],
      )
      return { code, invite: inviteFromRow(await fetchInviteById(client, id)) }
    } catch (err) {
      if (err.code !== '23505' || attempt === 2) throw err
    }
  }
  return { error: 'Could not create a code. Try again.' }
}
