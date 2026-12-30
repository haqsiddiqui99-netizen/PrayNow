import { randomInt } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { recordLogin } from './appUsers.js'
import { notifyUsers } from './notifications.js'

const CODE_HOURS = 24
const MAX_TRIES = 5
/** The same words for an unknown number, a wrong code and an old one, so nobody can find out who has an account. */
const BAD_CODE = 'This code is not right or has expired. Check it, or ask for a new one.'
// Compared against when there is no code, so the answer takes about as long either way.
const NO_CODE_HASH = bcrypt.hashSync('no code', 10)

/** Finds the account the way sign-in does: the full number first, then its last 10 digits. */
async function activeUserByMobile(client, mobile) {
  const digits = String(mobile ?? '').replace(/\D/g, '')
  for (const candidate of new Set([digits, digits.slice(-10)])) {
    if (candidate.length < 10) continue
    const { rows } = await client.query(
      `SELECT id, email, full_name, mobile, role, is_active FROM users WHERE mobile = $1`,
      [candidate],
    )
    if (rows[0]) return rows[0].is_active === false ? null : rows[0]
  }
  return null
}

/** Puts the person on the owner's list. Asking again while waiting changes nothing and sends no second alert. */
export async function requestReset(client, mobile) {
  const user = await activeUserByMobile(client, mobile)
  if (!user) return
  const { rows: open } = await client.query(`SELECT status FROM password_resets WHERE user_id = $1`, [user.id])
  if (open[0]?.status === 'waiting') return
  // A code that was already sent keeps working until the owner sends a new one.
  let { rows } = await client.query(
    `UPDATE password_resets SET status = 'waiting', requested_at = NOW()
     WHERE user_id = $1 AND status <> 'waiting' RETURNING user_id`,
    [user.id],
  )
  if (!rows[0]) {
    ;({ rows } = await client.query(
      `INSERT INTO password_resets (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING RETURNING user_id`,
      [user.id],
    ))
  }
  if (!rows[0]) return
  try {
    const { rows: owners } = await client.query(`SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE`)
    await notifyUsers(client, owners.map((o) => o.id), null, {
      type: 'password_reset',
      title: 'Password reset',
      body: `${user.full_name || 'Someone'} forgot their password and needs a code.`,
    })
  } catch (err) {
    console.warn('[notify] password reset alert failed', err instanceof Error ? err.message : err)
  }
}

/** People waiting for a code, then those with a code that still works. */
export async function listResets(client) {
  const { rows } = await client.query(
    `SELECT p.user_id, p.status, p.requested_at, p.sent_at, u.full_name, u.mobile, u.role
     FROM password_resets p INNER JOIN users u ON u.id = p.user_id
     WHERE u.is_active = TRUE AND (p.status = 'waiting' OR (p.status = 'sent' AND p.expires_at > $1))
     ORDER BY p.requested_at DESC LIMIT 200`,
    [new Date()],
  )
  const resets = rows.map((row) => ({
    userId: String(row.user_id),
    name: row.full_name || '',
    mobile: row.mobile || '',
    role: row.role,
    status: row.status,
    requestedAt: new Date(row.requested_at).toISOString(),
    sentAt: row.sent_at ? new Date(row.sent_at).toISOString() : null,
  }))
  const waiting = resets.filter((r) => r.status === 'waiting')
  return { resets: [...waiting, ...resets.filter((r) => r.status !== 'waiting')], waiting: waiting.length }
}

/** Makes a new code, which replaces any earlier one. Only its hash is kept, so it can be shown just this once. */
export async function issueCode(client, userId, ownerId) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  const { rows } = await client.query(
    `UPDATE password_resets
     SET status = 'sent', code_hash = $2, attempts = 0, expires_at = $3, sent_at = NOW(), sent_by = $4
     WHERE user_id = $1 AND status IN ('waiting', 'sent') RETURNING user_id`,
    [userId, await bcrypt.hash(code, 10), new Date(Date.now() + CODE_HOURS * 3600_000), ownerId],
  )
  return rows[0] ? { code, hours: CODE_HOURS } : null
}

/** Takes the person off the list. A code they were already sent stops working. */
export async function dismissReset(client, userId) {
  const { rows } = await client.query(
    `UPDATE password_resets SET status = 'dismissed', code_hash = '' WHERE user_id = $1 AND status IN ('waiting', 'sent') RETURNING user_id`,
    [userId],
  )
  return Boolean(rows[0])
}

/** Checks the code and saves the new password. Returns the account to sign in, or an error. */
export async function completeReset(client, { mobile, code, password }) {
  const user = await activeUserByMobile(client, mobile)
  // The try is counted before the code is checked, so many guesses at once cannot pass the limit.
  const { rows } = user
    ? await client.query(
        `UPDATE password_resets SET attempts = attempts + 1
         WHERE user_id = $1 AND code_hash <> '' AND attempts < $2 AND expires_at > $3 RETURNING code_hash`,
        [user.id, MAX_TRIES, new Date()],
      )
    : { rows: [] }
  const saved = rows[0]?.code_hash
  const right = await bcrypt.compare(code, saved || NO_CODE_HASH)
  if (!saved || !right) return { status: 400, error: BAD_CODE }

  const hash = await bcrypt.hash(password, 10)
  await client.query('BEGIN')
  try {
    const { rows: claimed } = await client.query(
      `UPDATE password_resets SET status = 'used', code_hash = '' WHERE user_id = $1 AND code_hash = $2 RETURNING user_id`,
      [user.id, saved],
    )
    if (!claimed[0]) {
      await client.query('ROLLBACK')
      return { status: 400, error: BAD_CODE }
    }
    await client.query(`UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1`, [user.id, hash])
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  }
  await recordLogin(client, user.id)
  return { user }
}
