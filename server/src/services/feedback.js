import { randomUUID } from 'node:crypto'

export const FEEDBACK_TOPICS = ['problem', 'suggestion', 'time', 'other']
export const FEEDBACK_STATUSES = ['new', 'done']
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** One signed-in person can send this many messages in 24 hours. Guests are limited by address. */
export const MAX_FEEDBACK_PER_DAY = 10

function clean(raw, max) {
  return String(raw ?? '').trim().slice(0, max)
}

export function feedbackFromBody(body) {
  const b = body || {}
  const message = clean(b.message, 1000)
  if (message.length < 5) return { error: 'Please write a short message' }
  const contact = clean(b.contact, 120)
  const digits = contact.replace(/\D/g, '').length
  const isMobile = /^[+\d\s()-]+$/.test(contact) && digits >= 8 && digits <= 15
  if (contact && !isMobile && !EMAIL_RE.test(contact)) {
    return { error: 'Please enter a valid mobile number or email' }
  }
  return {
    fields: {
      topic: FEEDBACK_TOPICS.includes(b.topic) ? b.topic : 'other',
      message,
      contact,
      city: clean(b.city, 80),
      appVersion: clean(b.appVersion, 40),
    },
  }
}

export async function insertFeedback(client, userId, fields) {
  let owner = null
  if (userId) {
    // A token can outlive its account, so check before pointing at it.
    const { rows } = await client.query(`SELECT id FROM users WHERE id = $1`, [userId])
    owner = rows[0]?.id ?? null
  }
  if (owner) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000)
    const { rows } = await client.query(
      `SELECT COUNT(*)::int AS n FROM app_feedback WHERE user_id = $1 AND created_at >= $2`,
      [owner, since],
    )
    if (rows[0].n >= MAX_FEEDBACK_PER_DAY) {
      return { status: 429, error: 'You have sent many messages today. Please try again tomorrow.' }
    }
  }
  const id = randomUUID()
  await client.query(
    `INSERT INTO app_feedback (id, user_id, topic, message, contact, city, app_version)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [id, owner, fields.topic, fields.message, fields.contact, fields.city, fields.appVersion],
  )
  return { status: 201, id }
}

/** Newest first, for the app owner. `status` is new, done or all. */
export async function listFeedback(client, status) {
  const wanted = FEEDBACK_STATUSES.includes(status) ? status : null
  const { rows } = await client.query(
    `SELECT f.id, f.topic, f.message, f.contact, f.city, f.app_version, f.status, f.created_at, f.user_id,
            u.full_name AS user_name
     FROM app_feedback f
     LEFT JOIN users u ON u.id = f.user_id
     ${wanted ? 'WHERE f.status = $1' : ''}
     ORDER BY f.created_at DESC
     LIMIT 300`,
    wanted ? [wanted] : [],
  )
  const { rows: waiting } = await client.query(`SELECT COUNT(*)::int AS n FROM app_feedback WHERE status = 'new'`)
  return {
    newCount: waiting[0].n,
    feedback: rows.map((row) => ({
      id: String(row.id),
      topic: row.topic,
      message: row.message,
      contact: row.contact || '',
      city: row.city || '',
      appVersion: row.app_version || '',
      status: row.status,
      userId: row.user_id ? String(row.user_id) : null,
      userName: row.user_name || '',
      createdAt: new Date(row.created_at).toISOString(),
    })),
  }
}

export async function setFeedbackStatus(client, id, status) {
  const { rowCount } = await client.query(
    `UPDATE app_feedback SET status = $2, updated_at = NOW() WHERE id = $1`,
    [id, status],
  )
  return rowCount > 0
}
