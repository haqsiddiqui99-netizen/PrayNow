import { randomUUID } from 'node:crypto'
import { upiInText } from './bankAccount.js'
import { adminIdsWith } from './mosquePermissions.js'
import { notifyUsers } from './notifications.js'

const PRAYERS = { fajr: 'Fajr', dhuhr: 'Dhuhr', juma: 'Juma', asr: 'Asr', maghrib: 'Maghrib', isha: 'Isha' }
const DAY_MS = 24 * 60 * 60 * 1000
const DAYS_AHEAD = 365
const KEEP_DAYS = 30
/** Open requests one person can have at all mosques together. */
const MAX_OPEN = 3

/** 'YYYY-MM-DD' in India, `add` days from now. */
export const indiaDay = (now = new Date(), add = 0) => new Date(now.getTime() + 5.5 * 60 * 60 * 1000 + add * DAY_MS).toISOString().slice(0, 10)
const isDay = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}
const text = (value, max) => String(value ?? '').trim().slice(0, max)
const wholeNumber = (value, max) => {
  const n = value === '' || value == null ? 0 : Number(value)
  return Number.isInteger(n) && n >= 0 && n <= max ? n : null
}
const dayText = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const whenText = (day, prayer, time) => `${dayText(day)}, ${prayer ? `after ${PRAYERS[prayer]}` : time}`

/** Returns `{ error }` for a bad or past day or time, otherwise the cleaned ones. */
function whenFromBody(body) {
  const day = body?.day
  if (!isDay(day) || day <= indiaDay() || day > indiaDay(new Date(), DAYS_AHEAD)) return { error: 'Choose a day from tomorrow, up to one year ahead.' }
  const prayer = Object.hasOwn(PRAYERS, String(body.afterPrayer)) ? body.afterPrayer : ''
  if (prayer === 'juma' && new Date(`${day}T00:00:00Z`).getUTCDay() !== 5) return { error: 'Juma is only on Friday. Choose another time.' }
  const time = prayer ? '' : text(body.startTime, 10).toUpperCase()
  if (!prayer && !/^(1[0-2]|[1-9]):[0-5]\d (AM|PM)$/.test(time)) return { error: 'Choose the namaz or the time.' }
  return { day, prayer, time }
}

/** Returns `{ error }` for bad input, otherwise the cleaned settings. */
export function settingsFromBody(body) {
  const fee = wholeNumber(body?.fee, 100000)
  if (fee === null) return { error: 'Enter the fee in whole rupees, up to 100000.' }
  const perDay = wholeNumber(body?.perDay, 10)
  if (!perDay) return { error: 'Enter how many Nikahs you can hold in a day, from 1 to 10.' }
  const needs = String(body?.needs ?? '').split('\n').map((line) => line.trim()).filter(Boolean).join('\n').slice(0, 500)
  const upi = upiInText(needs)
  if (upi) return upi
  const today = indiaDay()
  const closed = [...new Set((Array.isArray(body?.closed) ? body.closed : []).filter((day) => isDay(day) && day >= today))].sort().slice(0, 400)
  return { on: body?.on === true, hasImam: body?.hasImam !== false, perDay, fee, needs, closed }
}

const closedDays = (row) => String(row.closed_days).split(',').filter(Boolean)
const settingsFromRow = (row) => ({ on: Boolean(row.is_on), hasImam: Boolean(row.has_imam), perDay: row.per_day, fee: row.fee, needs: row.needs })

const settingsRow = async (client, dbId) => (await client.query(`SELECT * FROM mosque_nikah WHERE mosque_id = $1`, [dbId])).rows[0]

/** Days with as many confirmed Nikahs as the mosque can hold. */
function fullDays(confirmed, perDay) {
  const counts = new Map()
  for (const { day } of confirmed) counts.set(day, (counts.get(day) ?? 0) + 1)
  return [...counts].filter(([, n]) => n >= perDay).map(([day]) => day)
}

/** Mosques taking requests, with the days that are not free. Never says who booked or why a day is not free. */
export async function listNikah(client) {
  const { rows } = await client.query(
    `SELECT n.*, COALESCE(m.legacy_id::text, m.id::text) AS public_id FROM mosque_nikah n
     INNER JOIN mosques m ON m.id = n.mosque_id WHERE n.is_on = TRUE AND m.is_active = TRUE`,
  )
  if (!rows.length) return []
  const today = indiaDay()
  const { rows: confirmed } = await client.query(`SELECT mosque_id, day FROM nikah_requests WHERE status = 'confirmed' AND day >= $1`, [today])
  return rows.map((row) => {
    const { on: _on, perDay, ...shown } = settingsFromRow(row)
    const full = fullDays(confirmed.filter((c) => String(c.mosque_id) === String(row.mosque_id)), perDay)
    return { mosqueId: String(row.public_id), ...shown, busy: [...new Set([...closedDays(row), ...full])].filter((day) => day >= today).sort() }
  })
}

const requestFromRow = (r) => ({
  id: String(r.id), day: r.day, afterPrayer: r.after_prayer, startTime: r.start_time, needsImam: Boolean(r.needs_imam), guests: r.guests, note: r.note,
  status: r.status, offer: r.status === 'offered' ? { day: r.offer_day, afterPrayer: r.offer_prayer, startTime: r.offer_time } : null,
})

/** What the mosque's own admins see. */
export async function managerNikah(client, dbId) {
  const row = await settingsRow(client, dbId)
  const { rows } = await client.query(
    `SELECT r.*, u.full_name, u.mobile FROM nikah_requests r INNER JOIN users u ON u.id = r.user_id WHERE r.mosque_id = $1 ORDER BY r.day, r.created_at`,
    [dbId],
  )
  const today = indiaDay()
  const settings = row ? settingsFromRow(row) : null
  return {
    settings: settings && { ...settings, closed: closedDays(row).filter((day) => day >= today) },
    full: settings ? fullDays(rows.filter((r) => r.status === 'confirmed' && r.day >= today), settings.perDay) : [],
    requests: rows
      .filter((r) => r.day >= today || (r.status === 'offered' && r.offer_day >= today))
      .map((r) => ({ ...requestFromRow(r), name: r.full_name || '', mobile: r.mobile || '' })),
  }
}

export async function saveSettings(client, dbId, s, userId) {
  await client.query(
    (await settingsRow(client, dbId))
      ? `UPDATE mosque_nikah SET is_on = $2, has_imam = $3, per_day = $4, fee = $5, needs = $6, closed_days = $7, updated_by = $8, updated_at = NOW() WHERE mosque_id = $1`
      : `INSERT INTO mosque_nikah (mosque_id, is_on, has_imam, per_day, fee, needs, closed_days, updated_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [dbId, s.on, s.hasImam, s.perDay, s.fee, s.needs, s.closed.join(','), userId],
  )
}

const tell = async (client, userIds, dbId, payload) => {
  try {
    await notifyUsers(client, userIds, dbId, payload)
  } catch (err) {
    console.warn('[notify] nikah alert failed', err instanceof Error ? err.message : err)
  }
}

/** The mosque's admins who look after the board, or the app owner when it has none. */
async function nikahAdmins(client, dbId) {
  const ids = await adminIdsWith(client, dbId, 'board')
  if (ids.length) return ids
  return (await client.query(`SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE`)).rows.map((r) => r.id)
}
const mosqueName = async (client, dbId) => (await client.query(`SELECT name FROM mosques WHERE id = $1`, [dbId])).rows[0]?.name || 'the mosque'
const personName = async (client, userId) => (await client.query(`SELECT full_name FROM users WHERE id = $1`, [userId])).rows[0]?.full_name || 'Someone'

const isFree = async (client, row, day) => {
  if (closedDays(row).includes(day)) return false
  const { rows } = await client.query(`SELECT id FROM nikah_requests WHERE mosque_id = $1 AND status = 'confirmed' AND day = $2`, [row.mosque_id, day])
  return rows.length < row.per_day
}

export async function myNikah(client, userId) {
  const { rows } = await client.query(
    `SELECT r.*, COALESCE(m.legacy_id::text, m.id::text) AS public_id FROM nikah_requests r INNER JOIN mosques m ON m.id = r.mosque_id
     WHERE r.user_id = $1 ORDER BY r.created_at DESC`,
    [userId],
  )
  return rows.map((r) => ({ mosqueId: String(r.public_id), ...requestFromRow(r) }))
}

export async function askNikah(client, userId, dbId, body) {
  const row = await settingsRow(client, dbId)
  if (!row?.is_on) return { status: 409, error: 'This mosque is not taking Nikah requests now.' }
  const when = whenFromBody(body)
  if (when.error) return { status: 400, error: when.error }
  const guests = wholeNumber(body.guests, 5000)
  if (guests === null) return { status: 400, error: 'Enter about how many guests will come.' }
  if (!(await isFree(client, row, when.day))) return { status: 409, error: 'This day is not free any more. Please choose another day.' }
  const { rows: mine } = await client.query(`SELECT mosque_id, day FROM nikah_requests WHERE user_id = $1 AND status <> 'declined'`, [userId])
  if (mine.some((r) => String(r.mosque_id) === String(dbId) && r.day >= indiaDay())) return { status: 409, error: 'You already have a request at this mosque. Cancel it first to ask again.' }
  if (mine.filter((r) => r.day >= indiaDay()).length >= MAX_OPEN) return { status: 409, error: 'You have many requests waiting. Cancel one first.' }
  // One from a day that has passed makes room for the new one.
  await client.query(`DELETE FROM nikah_requests WHERE user_id = $1 AND mosque_id = $2 AND day < $3`, [userId, dbId, indiaDay()])
  try {
    await client.query(
      `INSERT INTO nikah_requests (id, mosque_id, user_id, day, after_prayer, start_time, needs_imam, guests, note) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [randomUUID(), dbId, userId, when.day, when.prayer, when.time, Boolean(row.has_imam) && body.needsImam !== false, guests, text(body.note, 200)],
    )
  } catch (err) {
    if (err?.code === '23505') return { status: 409, error: 'You already have a request at this mosque. Cancel it first to ask again.' }
    throw err
  }
  await tell(client, (await nikahAdmins(client, dbId)).filter((id) => String(id) !== String(userId)), dbId, {
    type: 'nikah_request',
    title: 'New Nikah request',
    body: `${await personName(client, userId)} asked for ${whenText(when.day, when.prayer, when.time)}.`,
  })
  return {}
}

export async function cancelNikah(client, userId, id) {
  const { rows } = await client.query(
    `DELETE FROM nikah_requests WHERE id = $1 AND user_id = $2 RETURNING mosque_id, day, after_prayer, start_time, status`,
    [id, userId],
  )
  const r = rows[0]
  if (!r || r.status === 'declined' || r.day < indiaDay()) return
  await tell(client, (await nikahAdmins(client, r.mosque_id)).filter((admin) => String(admin) !== String(userId)), r.mosque_id, {
    type: 'nikah_request',
    title: 'Nikah request cancelled',
    body: `${await personName(client, userId)} cancelled ${whenText(r.day, r.after_prayer, r.start_time)}.`,
  })
}

export const nikahRequest = async (client, id) => (await client.query(`SELECT * FROM nikah_requests WHERE id = $1`, [id])).rows[0]

/** Confirms on `when`, unless the day filled up. Holds the settings row, so two at once cannot take the same day. */
async function confirmOn(client, request, when, from) {
  if (when.day <= indiaDay()) return { status: 409, error: 'This day has passed. Please choose another day.' }
  await client.query('BEGIN')
  try {
    const { rows: held } = await client.query(`UPDATE mosque_nikah SET updated_at = NOW() WHERE mosque_id = $1 RETURNING *`, [request.mosque_id])
    if (!held[0] || !(await isFree(client, held[0], when.day))) {
      await client.query('ROLLBACK')
      return { status: 409, error: 'This day is closed or already taken.' }
    }
    const { rows } = await client.query(
      `UPDATE nikah_requests SET status = 'confirmed', day = $2, after_prayer = $3, start_time = $4, offer_day = '', offer_prayer = '', offer_time = '', answered_at = NOW()
       WHERE id = $1 AND status = $5 RETURNING id`,
      [request.id, when.day, when.prayer, when.time, from],
    )
    await client.query('COMMIT')
    return rows[0] ? {} : { status: 409, error: 'This request has changed. Please look again.' }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  }
}

/** The mosque's answer: 'confirmed', 'offered' with another time, or 'declined', which also calls off a confirmed one. */
export async function answerNikah(client, request, body) {
  const { status } = body ?? {}
  const asked = { day: request.day, prayer: request.after_prayer, time: request.start_time }
  const name = await mosqueName(client, request.mosque_id)
  if (status === 'confirmed') {
    const done = await confirmOn(client, request, asked, 'waiting')
    if (done.error) return done
    await tell(client, [request.user_id], request.mosque_id, {
      type: 'nikah', title: 'Your Nikah is confirmed', body: `${name}, ${whenText(asked.day, asked.prayer, asked.time)}.`,
    })
    return {}
  }
  if (status === 'offered') {
    const when = whenFromBody(body)
    if (when.error) return { status: 400, error: when.error }
    const row = await settingsRow(client, request.mosque_id)
    if (!row || !(await isFree(client, row, when.day))) return { status: 409, error: 'This day is closed or already taken.' }
    const { rows } = await client.query(
      `UPDATE nikah_requests SET status = 'offered', offer_day = $2, offer_prayer = $3, offer_time = $4, answered_at = NOW()
       WHERE id = $1 AND status IN ('waiting', 'offered') RETURNING id`,
      [request.id, when.day, when.prayer, when.time],
    )
    if (!rows[0]) return { status: 409, error: 'This request has changed. Please look again.' }
    await tell(client, [request.user_id], request.mosque_id, {
      type: 'nikah', title: 'Another time for your Nikah', body: `${name} suggests ${whenText(when.day, when.prayer, when.time)}. Open it to answer.`,
    })
    return {}
  }
  if (status !== 'declined') return { status: 400, error: 'Confirm, suggest another time or decline.' }
  const { rows } = await client.query(`UPDATE nikah_requests SET status = 'declined', answered_at = NOW() WHERE id = $1 AND status <> 'declined' RETURNING id`, [request.id])
  if (!rows[0]) return {}
  await tell(client, [request.user_id], request.mosque_id, {
    type: 'nikah',
    title: request.status === 'confirmed' ? 'Your Nikah booking was called off' : 'This mosque cannot hold your Nikah',
    body: request.status === 'confirmed'
      ? `${name} cannot hold it on ${whenText(asked.day, asked.prayer, asked.time)}. Please speak to them.`
      : `${name} could not take your request. You can ask for another day or another mosque.`,
  })
  return {}
}

/** The family says yes to the time the mosque suggested. */
export async function acceptOffer(client, request) {
  if (request.status !== 'offered') return { status: 409, error: 'This request has changed. Please look again.' }
  const when = { day: request.offer_day, prayer: request.offer_prayer, time: request.offer_time }
  const done = await confirmOn(client, request, when, 'offered')
  if (done.error) return done
  await tell(client, await nikahAdmins(client, request.mosque_id), request.mosque_id, {
    type: 'nikah_request', title: 'Nikah confirmed', body: `${await personName(client, request.user_id)} said yes to ${whenText(when.day, when.prayer, when.time)}.`,
  })
  return {}
}

/** Reminds the family and the mosque once, the day before. */
export async function remindNikah(client, now = new Date()) {
  // Not at night: 10 in the morning to 8 in the evening, India time.
  const hour = new Date(now.getTime() + 5.5 * 60 * 60 * 1000).getUTCHours()
  if (hour < 10 || hour >= 20) return 0
  // Marked first, so a second server never sends the same reminder.
  const { rows } = await client.query(
    `UPDATE nikah_requests SET reminded_at = $1 WHERE status = 'confirmed' AND reminded_at IS NULL AND day = $2
     RETURNING mosque_id, user_id, day, after_prayer, start_time`,
    [now, indiaDay(now, 1)],
  )
  for (const r of rows) {
    const when = r.after_prayer ? `after ${PRAYERS[r.after_prayer]}` : `at ${r.start_time}`
    await tell(client, [r.user_id], r.mosque_id, { type: 'nikah', title: 'Your Nikah is tomorrow', body: `${await mosqueName(client, r.mosque_id)}, ${when}. Check what the mosque asked you to bring.` })
    await tell(client, await nikahAdmins(client, r.mosque_id), r.mosque_id, { type: 'nikah_request', title: 'Nikah tomorrow', body: `${await personName(client, r.user_id)}, ${when}.` })
  }
  return rows.length
}

/** Requests hold people's names and plans, so they go 30 days after the day, or after the mosque said no. */
export async function pruneNikah(client, now = new Date()) {
  const before = indiaDay(now, -KEEP_DAYS)
  await client.query(`DELETE FROM nikah_requests WHERE day < $1 AND offer_day < $1`, [before])
  await client.query(`DELETE FROM nikah_requests WHERE status = 'declined' AND answered_at < $1`, [new Date(now.getTime() - KEEP_DAYS * DAY_MS)])
}
