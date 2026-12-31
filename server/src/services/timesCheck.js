import { randomUUID } from 'node:crypto'
import { recordCheck } from './certificates.js'
import { adminIdsWith, permissionsOf } from './mosquePermissions.js'
import { notifyUsers } from './notifications.js'

const PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']
const DAY_MS = 24 * 60 * 60 * 1000
/** Times are due for a check after this many days; admins hear about it again every two weeks. */
const DUE_DAYS = 30
const REMIND_AGAIN_DAYS = 14

const daysAgo = (days, now = Date.now()) => new Date(now - days * DAY_MS)
const iso = (value) => (value ? new Date(value).toISOString() : null)

/** Someone who may change the times has just looked at them, or changed them. */
export async function markTimesChecked(client, mosqueDbId, userId = null) {
  await client.query(`UPDATE mosques SET times_checked_at = NOW(), times_reminded_at = NULL, times_from_visitor = FALSE WHERE id = $1`, [mosqueDbId])
  // The times are saved already; only the count towards a certificate could be lost.
  if (userId) await recordCheck(client, userId, mosqueDbId).catch((err) => console.warn('Time check not counted:', err instanceof Error ? err.message : err))
}

/** Mosques that show a time somebody could check. Taraweeh places are left out: they have no daily times. */
async function mosquesWithTimes(client) {
  const { rows } = await client.query(
    `SELECT id, legacy_id, name, area, city, juma_namaz, times_checked_at, times_watched_from, times_reminded_at
     FROM mosques WHERE is_active = TRUE AND venue_type <> 'taraweeh_only'`,
  )
  const { rows: timed } = await client.query(`SELECT DISTINCT mosque_id FROM mosque_timings WHERE jamat <> ''`)
  const ids = new Set(timed.map((r) => String(r.mosque_id)))
  return rows.filter((r) => ids.has(String(r.id)) || r.juma_namaz)
}

/** Followers' answers in the last 30 days about the times shown now, as totals: by mosque, yes and no. */
async function answerTotals(client, mosqueDbId = null) {
  const { rows } = await client.query(
    `SELECT a.mosque_id, a.user_id, a.is_right FROM mosque_time_answers a
     INNER JOIN mosque_timings t ON t.mosque_id = a.mosque_id AND t.prayer_name = a.prayer AND t.jamat = a.jamat
     WHERE a.answered_at >= $1${mosqueDbId ? ' AND a.mosque_id = $2' : ''}`,
    mosqueDbId ? [daysAgo(DUE_DAYS), mosqueDbId] : [daysAgo(DUE_DAYS)],
  )
  const people = new Map()
  for (const row of rows) {
    const key = `${row.mosque_id} ${row.user_id}`
    // One person counts once. A "no" about any prayer matters more than a "yes" about another.
    people.set(key, { mosque: String(row.mosque_id), right: row.is_right && people.get(key)?.right !== false })
  }
  const totals = new Map()
  for (const { mosque, right } of people.values()) {
    const sum = totals.get(mosque) ?? { yes: 0, no: 0 }
    sum[right ? 'yes' : 'no'] += 1
    totals.set(mosque, sum)
  }
  return totals
}

export async function answersFor(client, mosqueDbId) {
  return (await answerTotals(client, mosqueDbId)).get(String(mosqueDbId)) ?? { yes: 0, no: 0 }
}

/** Saves a follower's answer about one jamaat. Only the totals are ever shown. */
export async function saveTimeAnswer(client, userId, mosqueDbId, body) {
  const prayer = String(body?.prayer ?? '')
  const jamat = String(body?.jamat ?? '').trim().slice(0, 16)
  if (!PRAYERS.includes(prayer) || !jamat || typeof body?.right !== 'boolean') return { status: 400, error: 'Please answer again.' }
  const { rows: follows } = await client.query(`SELECT mosque_id FROM mosque_subscriptions WHERE user_id = $1 AND mosque_id = $2`, [userId, mosqueDbId])
  if (!follows[0]) return { status: 403, error: 'Follow this mosque to answer.' }
  await client.query(`DELETE FROM mosque_time_answers WHERE user_id = $1 AND mosque_id = $2 AND prayer = $3`, [userId, mosqueDbId, prayer])
  await client.query(
    `INSERT INTO mosque_time_answers (id, mosque_id, user_id, prayer, jamat, is_right) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (mosque_id, user_id, prayer) DO NOTHING`,
    [randomUUID(), mosqueDbId, userId, prayer, jamat, body.right],
  )
  return { ok: true }
}

/** For the app owner: mosques whose times are due for a check. Never checked first, then the oldest. */
export async function listOldTimes(client) {
  const due = daysAgo(DUE_DAYS).getTime()
  const old = (await mosquesWithTimes(client)).filter((r) => !r.times_checked_at || new Date(r.times_checked_at).getTime() <= due)
  if (!old.length) return []
  const totals = await answerTotals(client)
  const { rows: staff } = await client.query(
    `SELECT a.mosque_id, a.permissions, a.is_main, u.full_name, u.mobile FROM mosque_assignments a
     INNER JOIN users u ON u.id = a.user_id WHERE u.is_active = TRUE`,
  )
  const admins = new Map()
  for (const row of staff) {
    if (!permissionsOf(row).includes('times')) continue
    const id = String(row.mosque_id)
    admins.set(id, [...(admins.get(id) ?? []), { name: row.full_name || '', mobile: row.mobile || '', main: Boolean(row.is_main) }])
  }
  return old
    .map((r) => ({
      id: String(r.legacy_id || r.id),
      name: r.name,
      area: [r.area, r.city].filter((part, i, all) => part && all.indexOf(part) === i).join(', '),
      checkedAt: iso(r.times_checked_at),
      remindedAt: iso(r.times_reminded_at),
      admins: (admins.get(String(r.id)) ?? []).sort((a, b) => Number(b.main) - Number(a.main)).map(({ name, mobile }) => ({ name, mobile })),
      ...(totals.get(String(r.id)) ?? { yes: 0, no: 0 }),
    }))
    .sort((a, b) => (a.checkedAt ?? '').localeCompare(b.checkedAt ?? '') || b.no - a.no || a.name.localeCompare(b.name))
}

/** Reminds admins whose times are due. One message each, however many mosques they look after. */
export async function remindOldTimes(client, now = new Date()) {
  // Not at night: 10 in the morning to 8 in the evening, India time.
  const hour = new Date(now.getTime() + 5.5 * 60 * 60 * 1000).getUTCHours()
  if (hour < 10 || hour >= 20) return 0
  const due = daysAgo(DUE_DAYS, now.getTime())
  const again = daysAgo(REMIND_AGAIN_DAYS, now.getTime())
  const byAdmin = new Map()
  for (const mosque of await mosquesWithTimes(client)) {
    if (new Date(mosque.times_checked_at ?? mosque.times_watched_from) > due) continue
    if (mosque.times_reminded_at && new Date(mosque.times_reminded_at) > again) continue
    const ids = await adminIdsWith(client, mosque.id, 'times')
    if (!ids.length) continue
    // Marked first, so a second server never sends the same reminder.
    const { rows } = await client.query(
      `UPDATE mosques SET times_reminded_at = $2 WHERE id = $1 AND (times_reminded_at IS NULL OR times_reminded_at <= $3) RETURNING id`,
      [mosque.id, now, again],
    )
    if (rows[0]) for (const id of ids) byAdmin.set(id, [...(byAdmin.get(id) ?? []), mosque])
  }
  for (const [userId, mosques] of byAdmin) {
    const one = mosques.length === 1 ? mosques[0] : null
    try {
      await notifyUsers(client, [userId], one?.id ?? null, {
        type: 'times_check',
        title: 'Please check your namaz times',
        body: one
          ? `Are the times shown for ${one.name} still right? One tap is enough.`
          : `${mosques.length} of your mosques need a check. Open each one and tap "Yes, all right".`,
      })
    } catch (err) {
      console.warn('[notify] times check reminder failed', err instanceof Error ? err.message : err)
    }
  }
  return byAdmin.size
}
