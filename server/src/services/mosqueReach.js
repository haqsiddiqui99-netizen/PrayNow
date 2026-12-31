import { isRealAzan, knownPrayer } from './azanDone.js'
import { permissionsOf } from './mosquePermissions.js'
import { notifyUsers } from './notifications.js'

/** How many people a mosque's azan reached, told to the people who look after it. Only totals, never who. */

const MIN_MS = 60 * 1000
const HOUR_MS = 60 * MIN_MS
const DAY_MS = 24 * HOUR_MS
/** Listeners have this long to say JazakAllah before the count is sent. */
const TELL_AFTER_MS = 10 * MIN_MS
/** An azan given again for the same prayer within this time counts as the same one. */
const SAME_AZAN_MS = 3 * HOUR_MS
const THANK_WITHIN_MS = 2 * HOUR_MS

/** "$1, $2" from `from` on. Not ANY($1): the in-memory database finds nothing with it. */
const marks = (list, from = 1) => list.map((_, i) => `$${i + from}`).join(', ')

const people = (n) => (n === 1 ? '1 person' : `${n} people`)

/** A listener says JazakAllah. The listen id is known only to the phone that listened, so guests can say it too. */
export async function thankForAzan(client, listenId, now = new Date()) {
  const { rows } = await client.query(
    `SELECT l.id, l.joined_at FROM azan_listens l INNER JOIN mosque_live_azan_sessions s ON s.id = l.session_id WHERE l.id = $1 AND s.kind = 'azan'`,
    [listenId],
  )
  if (!rows[0] || now.getTime() - new Date(rows[0].joined_at).getTime() > THANK_WITHIN_MS) return false
  await client.query(`UPDATE azan_listens SET thanked_at = $2 WHERE id = $1 AND thanked_at IS NULL`, [listenId, now])
  return true
}

/** Different people who heard these azans, and how many said JazakAllah. Whoever gave an azan is not its listener. */
async function heardIn(client, sessions) {
  const real = sessions.filter(isRealAzan)
  if (!real.length) return { heard: 0, thanked: 0 }
  const giver = new Map(real.map((s) => [String(s.id), `u:${s.started_by}`]))
  const { rows } = await client.query(`SELECT session_id, visitor, thanked_at FROM azan_listens WHERE session_id IN (${marks(real)})`, [...giver.keys()])
  const others = rows.filter((l) => l.visitor !== giver.get(String(l.session_id)))
  return {
    heard: new Set(others.map((l) => l.visitor)).size,
    thanked: new Set(others.filter((l) => l.thanked_at).map((l) => l.visitor)).size,
  }
}

/** The last seven days at one mosque, or at several together. */
export async function weekAt(client, dbIds, now = new Date()) {
  const since = new Date(now.getTime() - 7 * DAY_MS)
  const { rows: sessions } = await client.query(
    `SELECT id, started_by, started_at, ended_at, last_seen_at FROM mosque_live_azan_sessions
     WHERE started_at > $1 AND mosque_id IN (${marks(dbIds, 2)}) AND kind = 'azan' AND status = 'ended'`,
    [since, ...dbIds],
  )
  const { rows: follows } = await client.query(`SELECT user_id, created_at FROM mosque_subscriptions WHERE mosque_id IN (${marks(dbIds)})`, dbIds)
  return {
    ...(await heardIn(client, sessions)),
    followers: new Set(follows.map((f) => String(f.user_id))).size,
    newFollowers: new Set(follows.filter((f) => new Date(f.created_at) > since).map((f) => String(f.user_id))).size,
  }
}

/** Whether this admin gets the notifications below; null for someone who is not on the mosque's team. */
export async function reachNotesOn(client, userId, dbId) {
  const { rows } = await client.query(`SELECT reach_quiet FROM mosque_assignments WHERE user_id = $1 AND mosque_id = $2`, [userId, dbId])
  return rows[0] ? !rows[0].reach_quiet : null
}

export const setReachNotes = (client, userId, dbId, on) =>
  client.query(`UPDATE mosque_assignments SET reach_quiet = $3 WHERE user_id = $1 AND mosque_id = $2`, [userId, dbId, !on])

async function tell(client, userId, dbId, payload) {
  try {
    await notifyUsers(client, [userId], dbId, payload)
  } catch (err) {
    console.warn('[notify] mosque reach failed', err instanceof Error ? err.message : err)
  }
}

/** Ten minutes after an azan, tells the person who gave it how many heard it. Nothing when nobody did. */
export async function tellAzanReach(client, now = new Date()) {
  const { rows } = await client.query(
    `SELECT s.id, s.mosque_id, s.prayer_name, s.started_by, s.status, s.started_at, s.ended_at, s.last_seen_at, s.reach_told_at, u.is_active, u.role
     FROM mosque_live_azan_sessions s INNER JOIN users u ON u.id = s.started_by
     WHERE s.kind = 'azan' AND s.started_at > $1`,
    [new Date(now.getTime() - SAME_AZAN_MS)],
  )
  const azans = new Map()
  for (const row of rows) {
    const key = [row.mosque_id, row.started_by, row.prayer_name].join(' ')
    azans.set(key, [...(azans.get(key) ?? []), row])
  }
  let told = 0
  for (const azan of azans.values()) {
    const over = azan.every((s) => s.status === 'ended' && s.ended_at && now.getTime() - new Date(s.ended_at).getTime() >= TELL_AFTER_MS)
    const fresh = azan.filter((s) => !s.reach_told_at)
    if (!over || !fresh.length) continue
    // Marked first, so a second server never sends the same count.
    let mine = 0
    for (const s of fresh) {
      const { rows: marked } = await client.query(
        `UPDATE mosque_live_azan_sessions SET reach_told_at = $2 WHERE id = $1 AND reach_told_at IS NULL RETURNING id`,
        [s.id, now],
      )
      mine += marked.length
    }
    // Given again after the first count was sent: once is enough.
    if (mine < azan.length) continue
    const [{ mosque_id: dbId, started_by: userId, is_active: active, role, prayer_name: prayerName }] = azan
    const on = await reachNotesOn(client, userId, dbId)
    if (!active || on === false || (on === null && role !== 'admin')) continue
    const { heard, thanked } = await heardIn(client, azan)
    if (!heard) continue
    const prayer = knownPrayer(prayerName)
    await tell(client, userId, dbId, {
      type: 'azan_thanks',
      title: `${people(heard)} heard your ${prayer ? `${prayer} ` : ''}azan`,
      body: `${thanked ? `${heard === 1 ? 'They' : `${thanked} of them`} said JazakAllah. ` : ''}May Allah accept it from you.`,
    })
    told += 1
  }
  return told
}

function jumaTimes(mosque) {
  let sessions = mosque.juma_sessions
  try {
    if (typeof sessions === 'string') sessions = JSON.parse(sessions)
  } catch {
    sessions = []
  }
  const times = (Array.isArray(sessions) ? sessions : []).map((s) => String(s?.namaz ?? '').trim()).filter(Boolean)
  return times.length ? times : [String(mosque.juma_namaz ?? '').trim()].filter(Boolean)
}

/** Friday morning: one message for each admin about the week, however many mosques they look after. */
export async function tellFridayWeek(client, now = new Date()) {
  // 9 to 12 on Friday, India time.
  const india = new Date(now.getTime() + 5.5 * HOUR_MS)
  if (india.getUTCDay() !== 5 || india.getUTCHours() < 9 || india.getUTCHours() >= 12) return 0
  const { rows } = await client.query(
    `SELECT a.user_id, a.permissions, a.is_main, a.reach_quiet, m.id, m.venue_type, m.juma_namaz, m.juma_sessions
     FROM mosque_assignments a INNER JOIN users u ON u.id = a.user_id INNER JOIN mosques m ON m.id = a.mosque_id
     WHERE u.is_active = TRUE AND m.is_active = TRUE`,
  )
  const byAdmin = new Map()
  for (const row of rows) {
    if (!row.reach_quiet) byAdmin.set(row.user_id, [...(byAdmin.get(row.user_id) ?? []), row])
  }
  let told = 0
  for (const [userId, mosques] of byAdmin) {
    // Marked first, so a second server or a restart never sends it twice.
    const { rows: marked } = await client.query(
      `UPDATE users SET week_told_at = $2 WHERE id = $1 AND (week_told_at IS NULL OR week_told_at < $3) RETURNING id`,
      [userId, now, new Date(now.getTime() - 3 * DAY_MS)],
    )
    if (!marked[0]) continue
    const one = mosques.length === 1 ? mosques[0] : null
    const yours = one ? 'your mosque' : 'your mosques'
    const { heard, thanked, newFollowers } = await weekAt(client, mosques.map((m) => m.id), now)
    const juma = one && one.venue_type !== 'taraweeh_only' && permissionsOf(one).includes('times') ? jumaTimes(one) : []
    if (!heard && !newFollowers && !juma.length) continue
    const parts = []
    if (heard && thanked) parts.push(`${thanked} said JazakAllah.`)
    if (heard && newFollowers) parts.push(`${newFollowers} new ${newFollowers === 1 ? 'person follows' : 'people follow'} you.`)
    if (juma.length) parts.push(`Juma is at ${juma.join(' and ')}. Is that still right?`)
    await tell(client, userId, one?.id ?? null, {
      type: 'mosque_week',
      title: heard
        ? `${people(heard)} heard the azan from ${yours} this week`
        : newFollowers
          ? `${newFollowers} new ${newFollowers === 1 ? 'person follows' : 'people follow'} ${yours}`
          : 'Juma Mubarak',
      body: parts.join(' '),
    })
    told += 1
  }
  return told
}
