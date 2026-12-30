import { upiInText } from './bankAccount.js'
import { moonDates, saveMoonDate } from './moonDates.js'
import { notifyMosqueSubscribers, notifyUsers } from './notifications.js'
import { listBoards } from './ramadanBoard.js'

const MAX_JAMATS = 6
export const EID_NAME = { fitr: 'Eid al-Fitr', adha: 'Eid al-Adha' }

/** "Wed 10 March" */
export const dayText = (ymd) =>
  new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(',', '')

const minutesOf = (clock) => {
  const m = String(clock ?? '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 12 || Number(m[2]) > 59) return null
  return (Number(m[1]) % 12) * 60 + Number(m[2]) + (m[3].toUpperCase() === 'PM' ? 720 : 0)
}
const clockOf = (min) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')} AM`

/** Returns `{ error }` for bad input, otherwise the cleaned fields. No jamats means the times are taken off. */
export function eidFieldsFromBody(body) {
  if (!Array.isArray(body?.jamats) || body.jamats.length > MAX_JAMATS) return { error: `Add up to ${MAX_JAMATS} jamats` }
  const minutes = body.jamats.map(minutesOf)
  if (minutes.some((m) => m === null || m < 300 || m >= 720)) return { error: 'Eid namaz is in the morning. Enter times from 5:00 AM to 11:59 AM.' }
  const place = String(body.place ?? '').trim().slice(0, 160)
  const note = String(body.note ?? '').trim().slice(0, 300)
  const upi = upiInText(place, note)
  if (upi) return upi
  return { jamats: [...new Set(minutes)].sort((a, b) => a - b).map(clockOf), place, note }
}

const timesFromRow = (row) => ({
  mosqueId: String(row.public_id),
  jamats: String(row.jamats).split(',').filter(Boolean),
  place: row.place || '',
  note: row.note || '',
})

export async function listEidTimes(client, eidKey) {
  const { rows } = await client.query(
    `SELECT e.jamats, e.place, e.note, COALESCE(m.legacy_id::text, m.id::text) AS public_id
     FROM mosque_eid_times e INNER JOIN mosques m ON m.id = e.mosque_id
     WHERE e.eid_key = $1 AND m.is_active = TRUE`,
    [eidKey],
  )
  return rows.map(timesFromRow)
}

/** The public answer: this Eid, the mosques that added their times, the dates of Ramadan, and what mosques offer in it. */
export async function eidNow(client) {
  const moon = await moonDates(client)
  const { eid, nextEid, ramadan } = moon
  return { eid, next: nextEid, ramadan, mosques: eid ? await listEidTimes(client, eid.key) : [], boards: await listBoards(client, moon) }
}

const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][n] || 'th'}`
const jamatText = (jamats) => (jamats.length === 1 ? jamats[0] : jamats.map((time, i) => `${ordinal(i + 1)} jamat ${time}`).join(', '))

/** Saves a mosque's times. Followers are told the first time, and when a time or the place changes. */
export async function saveEidTimes(client, mosque, eid, fields, userId) {
  const { rows } = await client.query(`SELECT jamats, place FROM mosque_eid_times WHERE mosque_id = $1 AND eid_key = $2`, [mosque.dbId, eid.key])
  const before = rows[0]
  const jamats = fields.jamats.join(',')
  if (!jamats) {
    await client.query(`DELETE FROM mosque_eid_times WHERE mosque_id = $1 AND eid_key = $2`, [mosque.dbId, eid.key])
  } else if (before) {
    await client.query(
      `UPDATE mosque_eid_times SET jamats = $3, place = $4, note = $5, updated_by = $6, updated_at = NOW() WHERE mosque_id = $1 AND eid_key = $2`,
      [mosque.dbId, eid.key, jamats, fields.place, fields.note, userId],
    )
  } else {
    await client.query(
      `INSERT INTO mosque_eid_times (mosque_id, eid_key, jamats, place, note, updated_by) VALUES ($1, $2, $3, $4, $5, $6)`,
      [mosque.dbId, eid.key, jamats, fields.place, fields.note, userId],
    )
  }
  if (before ? before.jamats === jamats && (before.place || '') === fields.place : !jamats) return null

  const day = `${eid.confirmed ? '' : 'Expected '}${dayText(eid.date)}`
  const title = !jamats ? 'Eid namaz times removed' : before ? 'Eid namaz changed' : `${EID_NAME[eid.kind]} namaz`
  const body = jamats
    ? [jamatText(fields.jamats), fields.place && `at ${fields.place}`, day].filter(Boolean).join(' · ')
    : 'Please ask the mosque for the new time.'
  try {
    const { notified } = await notifyMosqueSubscribers(client, mosque.dbId, { type: 'announcement', title: `${mosque.name}: ${title}`, body })
    return notified
  } catch (err) {
    console.warn('[notify] Eid times alert failed', err instanceof Error ? err.message : err)
    return 0
  }
}

/** The owner sets the day once the moon is sighted. Followers hear about it only if it is not the day they were shown. */
export async function saveEidDate(client, eid, day, userId) {
  await saveMoonDate(client, eid.key, day, userId)
  if (day === eid.date) return 0
  try {
    // One message each, however many of these mosques a person follows.
    const { rows } = await client.query(
      `SELECT DISTINCT s.user_id FROM mosque_subscriptions s
       INNER JOIN mosque_eid_times e ON e.mosque_id = s.mosque_id WHERE e.eid_key = $1`,
      [eid.key],
    )
    const { notified } = await notifyUsers(client, rows.map((r) => r.user_id), null, {
      type: 'announcement',
      title: `${EID_NAME[eid.kind]} is on ${dayText(day)}`,
      body: 'The date has changed. Your mosque’s Eid namaz times are in the app.',
    })
    return notified
  } catch (err) {
    console.warn('[notify] Eid date alert failed', err instanceof Error ? err.message : err)
    return 0
  }
}
