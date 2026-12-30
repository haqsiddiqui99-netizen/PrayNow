import { randomUUID } from 'node:crypto'
import { upiInText } from './bankAccount.js'
import { adminIdsWith } from './mosquePermissions.js'
import { notifyUsers } from './notifications.js'

const KINDS = { qaida: 'Qaida', nazra: 'Nazra Quran', hifz: 'Hifz', tajweed: 'Tajweed', deeniyat: 'Deeniyat', urdu: 'Urdu' }
const AUDIENCES = ['children', 'boys', 'girls', 'women', 'men', 'everyone']
const FOR_CHILDREN = ['children', 'boys', 'girls']
const PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']
const MAX_CLASSES = 20
/** Open requests one person can have at all mosques together. */
const MAX_OPEN = 6
const DAY_MS = 24 * 60 * 60 * 1000
/** Admins are asked if a class still runs after 6 months, and it is hidden a month later without an answer. */
const ASK_DAYS = 180
const HIDE_DAYS = 210
const KEEP_ANSWERED_DAYS = 30
const KEEP_WAITING_DAYS = 90

const daysAgo = (days, now = Date.now()) => new Date(now - days * DAY_MS)
const text = (value, max) => String(value ?? '').trim().slice(0, max)
const wholeNumber = (value, max) => {
  const n = value === '' || value == null ? 0 : Number(value)
  return Number.isInteger(n) && n >= 0 && n <= max ? n : null
}

/** Returns `{ error }` for bad input, otherwise the cleaned class. */
export function classFromBody(body) {
  if (!Object.hasOwn(KINDS, String(body?.kind)) || !AUDIENCES.includes(body.audience)) return { error: 'Choose the class and who it is for.' }
  const child = FOR_CHILDREN.includes(body.audience)
  const ageFrom = child ? wholeNumber(body.ageFrom, 18) : 0
  const ageTo = child ? wholeNumber(body.ageTo, 18) : 0
  if (ageFrom === null || ageTo === null) return { error: 'Enter ages up to 18.' }
  if (ageFrom && ageTo && ageFrom > ageTo) return { error: 'The first age must be the lower one.' }
  const days = Array.isArray(body.days) ? [0, 1, 2, 3, 4, 5, 6].filter((d) => body.days.includes(d)) : []
  if (!days.length) return { error: 'Choose the days of the class.' }
  const afterPrayer = PRAYERS.includes(body.afterPrayer) ? body.afterPrayer : ''
  const startTime = afterPrayer ? '' : text(body.startTime, 10).toUpperCase()
  if (!afterPrayer && !/^(1[0-2]|[1-9]):[0-5]\d (AM|PM)$/.test(startTime)) return { error: 'Choose the namaz or the time of the class.' }
  const fee = wholeNumber(body.fee, 20000)
  if (fee === null) return { error: 'Enter the monthly fee in whole rupees, up to 20000.' }
  const note = text(body.note, 200)
  const upi = upiInText(note)
  if (upi) return upi
  return { kind: body.kind, audience: body.audience, ageFrom, ageTo, days, afterPrayer, startTime, fee, note }
}

const classFromRow = (row) => ({
  id: String(row.id),
  mosqueId: String(row.public_id),
  kind: row.kind,
  audience: row.audience,
  ageFrom: row.age_from,
  ageTo: row.age_to,
  days: String(row.days).split('').map(Number),
  afterPrayer: row.after_prayer,
  startTime: row.start_time,
  fee: row.fee,
  note: row.note,
  full: Boolean(row.is_full),
})

const CLASS_SQL = `SELECT c.*, COALESCE(m.legacy_id::text, m.id::text) AS public_id, m.name AS mosque_name
  FROM mosque_classes c INNER JOIN mosques m ON m.id = c.mosque_id`

/** Every class people can see now. */
export async function listClasses(client) {
  const { rows } = await client.query(`${CLASS_SQL} WHERE m.is_active = TRUE AND c.confirmed_at > $1 ORDER BY c.created_at`, [daysAgo(HIDE_DAYS)])
  return rows.map(classFromRow)
}

/** What the mosque's own admins see: their classes, who asked, and whether to ask them if the classes still run. */
export async function managerClasses(client, dbId) {
  const { rows } = await client.query(`${CLASS_SQL} WHERE c.mosque_id = $1 ORDER BY c.created_at`, [dbId])
  const { rows: requests } = await client.query(
    `SELECT r.id, r.class_id, r.age, r.note, r.status, u.full_name, u.mobile, c.kind
     FROM class_requests r INNER JOIN mosque_classes c ON c.id = r.class_id INNER JOIN users u ON u.id = r.user_id
     WHERE c.mosque_id = $1 ORDER BY r.created_at`,
    [dbId],
  )
  const due = daysAgo(ASK_DAYS)
  return {
    classes: rows.map(classFromRow),
    askRunning: rows.some((r) => new Date(r.confirmed_at) <= due),
    hidden: rows.some((r) => new Date(r.confirmed_at) <= daysAgo(HIDE_DAYS)),
    requests: requests.map((r) => ({
      id: String(r.id), classId: String(r.class_id), kind: r.kind, age: r.age, note: r.note, status: r.status, name: r.full_name || '', mobile: r.mobile || '',
    })),
  }
}

export const classRow = async (client, id) => (await client.query(`${CLASS_SQL} WHERE c.id = $1`, [id])).rows[0]

export async function addClass(client, dbId, c, userId) {
  const { rows } = await client.query(`SELECT COUNT(*)::int AS n FROM mosque_classes WHERE mosque_id = $1`, [dbId])
  if (Number(rows[0].n) >= MAX_CLASSES) return { status: 409, error: `A mosque can add up to ${MAX_CLASSES} classes. Remove one first.` }
  await client.query(
    `INSERT INTO mosque_classes (id, mosque_id, kind, audience, age_from, age_to, days, after_prayer, start_time, fee, note, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [randomUUID(), dbId, c.kind, c.audience, c.ageFrom, c.ageTo, c.days.join(''), c.afterPrayer, c.startTime, c.fee, c.note, userId],
  )
  return {}
}

export const updateClass = (client, id, c, userId) =>
  client.query(
    `UPDATE mosque_classes SET kind = $2, audience = $3, age_from = $4, age_to = $5, days = $6, after_prayer = $7, start_time = $8,
       fee = $9, note = $10, updated_by = $11, confirmed_at = NOW(), reminded_at = NULL WHERE id = $1`,
    [id, c.kind, c.audience, c.ageFrom, c.ageTo, c.days.join(''), c.afterPrayer, c.startTime, c.fee, c.note, userId],
  )

export const setClassFull = (client, id, full) => client.query(`UPDATE mosque_classes SET is_full = $2 WHERE id = $1`, [id, full])

export const confirmClasses = (client, dbId) =>
  client.query(`UPDATE mosque_classes SET confirmed_at = NOW(), reminded_at = NULL WHERE mosque_id = $1`, [dbId])

const tell = async (client, userIds, dbId, payload) => {
  try {
    await notifyUsers(client, userIds, dbId, payload)
  } catch (err) {
    console.warn('[notify] class alert failed', err instanceof Error ? err.message : err)
  }
}

/** The mosque's admins who look after the board, or the app owner when it has none. */
async function classAdmins(client, dbId) {
  const ids = await adminIdsWith(client, dbId, 'board')
  if (ids.length) return ids
  return (await client.query(`SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE`)).rows.map((r) => r.id)
}

export async function removeClass(client, row) {
  const { rows } = await client.query(`SELECT user_id FROM class_requests WHERE class_id = $1 AND status <> 'declined'`, [row.id])
  const { rows: gone } = await client.query(`DELETE FROM mosque_classes WHERE id = $1 RETURNING id`, [row.id])
  if (!gone[0] || !rows.length) return
  await tell(client, rows.map((r) => r.user_id), row.mosque_id, {
    type: 'class_place',
    title: 'Class removed',
    body: `${row.mosque_name} removed its ${KINDS[row.kind]} class. Please speak to the mosque if you had a place.`,
  })
}

const forWhom = (age) => (age ? ` for a child, age ${age}` : '')

export async function myRequests(client, userId) {
  const { rows } = await client.query(`SELECT id, class_id, age, status FROM class_requests WHERE user_id = $1 ORDER BY created_at`, [userId])
  return rows.map((r) => ({ id: String(r.id), classId: String(r.class_id), age: r.age, status: r.status }))
}

export async function askPlace(client, userId, row, body) {
  if (row.is_full) return { status: 409, error: 'This class is full now.' }
  const child = FOR_CHILDREN.includes(row.audience)
  const age = wholeNumber(body?.age, 18)
  if (age === null || (child && !age) || (['women', 'men'].includes(row.audience) && age)) return { status: 400, error: "Enter the child's age, up to 18." }
  if (age && ((row.age_from && age < row.age_from) || (row.age_to && age > row.age_to))) {
    return { status: 400, error: 'This class is for another age. Please choose another class.' }
  }
  const { rows: mine } = await client.query(`SELECT class_id, age, status FROM class_requests WHERE user_id = $1`, [userId])
  const before = mine.find((r) => String(r.class_id) === String(row.id) && Number(r.age) === age)
  if (before?.status === 'declined') return { status: 409, error: 'This mosque could not give you a place. Please speak to them.' }
  if (before) return { status: 409, error: 'You already asked for this place.' }
  if (mine.filter((r) => r.status === 'waiting').length >= MAX_OPEN) return { status: 409, error: 'You have many requests waiting. Cancel one first.' }
  try {
    await client.query(`INSERT INTO class_requests (id, class_id, user_id, age, note) VALUES ($1, $2, $3, $4, $5)`, [
      randomUUID(), row.id, userId, age, text(body?.note, 200),
    ])
  } catch (err) {
    if (err?.code === '23505') return { status: 409, error: 'You already asked for this place.' }
    throw err
  }
  const { rows: people } = await client.query(`SELECT full_name FROM users WHERE id = $1`, [userId])
  await tell(client, (await classAdmins(client, row.mosque_id)).filter((id) => String(id) !== String(userId)), row.mosque_id, {
    type: 'class_request',
    title: `Place asked in ${KINDS[row.kind]}`,
    body: `${people[0]?.full_name || 'Someone'} asked for a place${forWhom(age)}.`,
  })
  return {}
}

/** A declined one stays until it is deleted by age, so nobody can ask again and again. */
export async function cancelRequest(client, userId, id) {
  const { rows } = await client.query(
    `DELETE FROM class_requests WHERE id = $1 AND user_id = $2 AND status <> 'declined' RETURNING class_id, age, status`,
    [id, userId],
  )
  if (rows[0]?.status !== 'accepted') return
  const row = await classRow(client, rows[0].class_id)
  const { rows: people } = await client.query(`SELECT full_name FROM users WHERE id = $1`, [userId])
  await tell(client, await classAdmins(client, row.mosque_id), row.mosque_id, {
    type: 'class_request',
    title: `Place free again in ${KINDS[row.kind]}`,
    body: `${people[0]?.full_name || 'Someone'} gave back a place${forWhom(rows[0].age)}.`,
  })
}

export const requestRow = async (client, id) => (await client.query(`SELECT * FROM class_requests WHERE id = $1`, [id])).rows[0]

/** 'accepted' gives a place. 'declined' says the class is full, so it stops taking requests too. */
export async function answerRequest(client, request, row, status) {
  const { rows } = await client.query(
    `UPDATE class_requests SET status = $2, answered_at = NOW() WHERE id = $1 AND status <> $2 RETURNING id`,
    [request.id, status],
  )
  if (!rows[0]) return
  const yes = status === 'accepted'
  if (!yes) await setClassFull(client, row.id, true)
  await tell(client, [request.user_id], row.mosque_id, {
    type: 'class_place',
    title: yes ? 'You have a place in the class' : 'This class is full',
    body: yes
      ? `${row.mosque_name} gave a place in ${KINDS[row.kind]}${forWhom(request.age)}.`
      : `${row.mosque_name} has no place in ${KINDS[row.kind]} now. You can ask at another mosque.`,
  })
}

/** Asks once, 6 months after a class was last confirmed. */
export async function remindClasses(client, now = new Date()) {
  // Not at night: 10 in the morning to 8 in the evening, India time.
  const hour = new Date(now.getTime() + 5.5 * 60 * 60 * 1000).getUTCHours()
  if (hour < 10 || hour >= 20) return 0
  // Marked first, so a second server never sends the same reminder.
  const { rows } = await client.query(
    `UPDATE mosque_classes SET reminded_at = $1 WHERE reminded_at IS NULL AND confirmed_at <= $2 RETURNING mosque_id`,
    [now, daysAgo(ASK_DAYS, now.getTime())],
  )
  const mosques = [...new Set(rows.map((r) => String(r.mosque_id)))]
  for (const id of mosques) {
    await tell(client, await classAdmins(client, id), id, {
      type: 'class_request',
      title: 'Are your classes still running?',
      body: 'Open your mosque and tap "Yes, still running". Without an answer they are hidden in a month.',
    })
  }
  return mosques.length
}

/** Requests hold names and children's ages, so they go soon after the answer. */
export async function pruneClassRequests(client) {
  await client.query(`DELETE FROM class_requests WHERE answered_at < $1`, [daysAgo(KEEP_ANSWERED_DAYS)])
  await client.query(`DELETE FROM class_requests WHERE status = 'waiting' AND created_at < $1`, [daysAgo(KEEP_WAITING_DAYS)])
}
