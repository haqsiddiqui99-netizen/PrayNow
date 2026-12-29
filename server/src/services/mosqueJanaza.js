import { upiInText } from './bankAccount.js'

const PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']

/** A janaza and its notifications stay until the namaz is over: this long after its time, as it can start late. */
const SHOW_AFTER_MS = 30 * 60 * 1000

/** Followers get at most one reminder per janaza in this time. */
const REMIND_EVERY_MS = 10 * 60 * 1000

export const janazaEndsAt = (prayerAt) => new Date(new Date(prayerAt).getTime() + SHOW_AFTER_MS)

const SELECT_JANAZA = `
  SELECT j.id, j.deceased_name, j.after_prayer, j.before_prayer, j.prayer_place, j.prayer_at, j.burial, j.note, j.community, j.created_at, j.reminded_at, j.reminder_count,
         COALESCE(m.legacy_id::text, m.id::text) AS public_id, m.name AS mosque_name
  FROM mosque_janaza j
  INNER JOIN mosques m ON m.id = j.mosque_id`

export function janazaFromRow(row) {
  return {
    id: String(row.id),
    mosqueId: String(row.public_id),
    mosqueName: row.mosque_name || '',
    deceasedName: row.deceased_name || '',
    community: row.community || '',
    afterPrayer: row.after_prayer || null,
    beforePrayer: row.before_prayer || null,
    prayerPlace: row.prayer_place || '',
    prayerAt: new Date(row.prayer_at).toISOString(),
    burial: row.burial || '',
    note: row.note || '',
    createdAt: new Date(row.created_at).toISOString(),
    remindedAt: row.reminded_at ? new Date(row.reminded_at).toISOString() : null,
    reminderCount: Number(row.reminder_count) || 0,
  }
}

/** Janazas still worth showing, soonest first; optionally for one mosque. */
export async function listActiveJanaza(client, mosqueDbId = null) {
  const params = [new Date(Date.now() - SHOW_AFTER_MS)]
  let where = 'WHERE j.prayer_at >= $1'
  if (mosqueDbId) {
    params.push(mosqueDbId)
    where += ' AND j.mosque_id = $2'
  }
  const { rows } = await client.query(`${SELECT_JANAZA} ${where} ORDER BY j.prayer_at ASC LIMIT 200`, params)
  return rows.map(janazaFromRow)
}

export async function fetchJanazaById(client, id) {
  const { rows } = await client.query(`${SELECT_JANAZA} WHERE j.id = $1`, [id])
  return rows[0] ? janazaFromRow(rows[0]) : null
}

/** The given janazas, also those whose time has passed. */
export async function fetchJanazaByIds(client, ids) {
  if (!ids.length) return []
  // Not ANY($1): the in-memory database finds nothing with it.
  const list = ids.map((_, i) => `$${i + 1}`).join(', ')
  const { rows } = await client.query(`${SELECT_JANAZA} WHERE j.id IN (${list})`, ids)
  return rows.map(janazaFromRow)
}

/** Returns `{ error }` for bad input, otherwise the cleaned fields. */
export function janazaFieldsFromBody(body) {
  const deceasedName = String(body?.deceasedName || '').trim().slice(0, 160)
  const afterPrayer = body?.afterPrayer ? String(body.afterPrayer) : null
  const beforePrayer = !afterPrayer && body?.beforePrayer ? String(body.beforePrayer) : null
  if (afterPrayer && !PRAYERS.includes(afterPrayer)) return { error: 'Pick a prayer' }
  if (beforePrayer && !PRAYERS.includes(beforePrayer)) return { error: 'Pick a prayer' }
  const prayerAt = new Date(String(body?.prayerAt || ''))
  if (Number.isNaN(prayerAt.getTime())) return { error: 'Pick the janaza time' }
  const now = Date.now()
  if (prayerAt.getTime() < now - 30 * 60 * 1000) return { error: 'That time has already passed' }
  if (prayerAt.getTime() > now + 3 * 24 * 60 * 60 * 1000) return { error: 'Pick a time within the next 3 days' }
  const burial = String(body?.burial || '').trim().slice(0, 255)
  const note = String(body?.note || '').trim().slice(0, 1000)
  const upi = upiInText(body?.deceasedName, body?.prayerPlace, body?.burial, note)
  if (upi) return upi
  const community = String(body?.community || '').trim().slice(0, 160)
  const prayerPlace = String(body?.prayerPlace || '').trim().slice(0, 255)
  return { deceasedName, afterPrayer, beforePrayer, prayerAt, prayerPlace, burial, note, community, ...noticeTimeFromBody(body) }
}

/** The clock as the mosque admin sees it; the server doesn't know the mosque's time zone. */
export function noticeTimeFromBody(body) {
  const clock = /^\d{1,2}:\d{2} (AM|PM)$/.test(String(body?.clock || '')) ? String(body.clock) : ''
  return { clock, tomorrow: body?.tomorrow === true }
}

/**
 * Books a reminder for now, so two taps can't send two. Returns the janaza, or `{ error, status }`.
 * `undo` gives the turn back when sending fails.
 */
export async function claimJanazaReminder(client, id, mosqueDbId) {
  const now = new Date()
  const { rows } = await client.query('SELECT reminded_at, reminder_count FROM mosque_janaza WHERE id = $1 AND mosque_id = $2', [id, mosqueDbId])
  if (!rows[0]) return { error: 'Janaza not found', status: 404 }
  const { rows: claimed } = await client.query(
    `UPDATE mosque_janaza SET reminded_at = $1, reminder_count = reminder_count + 1
     WHERE id = $2 AND prayer_at > $1 AND (reminded_at IS NULL OR reminded_at <= $3)
     RETURNING id`,
    [now, id, new Date(now.getTime() - REMIND_EVERY_MS)],
  )
  const janaza = await fetchJanazaById(client, id)
  if (!janaza) return { error: 'Janaza not found', status: 404 }
  if (!claimed.length) {
    return new Date(janaza.prayerAt) <= now
      ? { error: 'The janaza time has passed', status: 409 }
      : { error: 'Followers were reminded less than 10 minutes ago', status: 429 }
  }
  const undo = () => client.query('UPDATE mosque_janaza SET reminded_at = $1, reminder_count = $2 WHERE id = $3', [rows[0].reminded_at, rows[0].reminder_count, id])
  return { janaza, undo }
}

/** "Tomorrow, before Asr, 4:45 PM · Eidgah · note" for the followers' notification. */
export function janazaNotice(fields) {
  const anchor = fields.afterPrayer ? `after ${fields.afterPrayer}` : fields.beforePrayer ? `before ${fields.beforePrayer}` : ''
  const time = [fields.tomorrow ? 'tomorrow' : '', anchor, fields.clock].filter(Boolean).join(', ') || 'janaza prayer'
  return [
    fields.deceasedName,
    fields.community,
    time[0].toUpperCase() + time.slice(1),
    fields.prayerPlace && `Namaz at ${fields.prayerPlace}`,
    fields.note,
  ].filter(Boolean).join(' · ').slice(0, 500)
}
