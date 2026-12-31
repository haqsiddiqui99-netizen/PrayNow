import { randomUUID } from 'node:crypto'
import { adminIdsWith, denied, permissionsOf } from './mosquePermissions.js'
import { reviewerIds } from './mosqueCorrections.js'
import { fetchMosqueById, saveMaghribOffset, upsertMosqueTimings } from './mosques.js'
import { notifyMosqueSubscribers, notifyUsers } from './notifications.js'
import { metres } from './roadGraph.js'
import { markTimesChecked } from './timesCheck.js'

const PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']
/** When a jamaat can be, in minutes from midnight. The same as in mobile/src/utils/boardTimes.ts. */
const WINDOWS = { Fajr: [180, 480], Dhuhr: [720, 930], Asr: [840, 1110], Maghrib: [990, 1230], Isha: [1080, 1410], Juma: [720, 930] }
/** The board gives no clock for this one: the jamaat follows the sunset. */
const SUNSET = 'sunset'
const SUNSET_AZAN_AFTER = 5

const MAX_ACCURACY_M = 50
const MAX_AWAY_M = 150
const MAX_WAITING = 10
const DAY_MS = 24 * 60 * 60 * 1000
/** Times somebody looked at more recently than this are not asked for. */
const FRESH_DAYS = 30
/** The app owner takes over when a mosque's own admins leave it this long. */
const OWNER_AFTER_DAYS = 7

const number = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const minutesOf = (clock) => {
  const m = String(clock ?? '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 12 || Number(m[2]) > 59) return null
  return (Number(m[1]) % 12) * 60 + Number(m[2]) + (m[3].toUpperCase() === 'PM' ? 720 : 0)
}
const clockOf = (total) => `${Math.floor(total / 60) % 12 || 12}:${String(total % 60).padStart(2, '0')} ${total >= 720 ? 'PM' : 'AM'}`

/** What this kind of place can have on its board. Several Juma sittings are left to its admins. */
function askedOf(mosque, noJuma) {
  if (mosque.venueType === 'taraweeh_only') return []
  const juma = !noJuma && mosque.jumaTimings.sessions.length <= 1 ? ['Juma'] : []
  return mosque.venueType === 'juma_only' ? juma : [...PRAYERS, ...juma]
}

/** The times shown now, in the same form as a report. */
function shownNow(mosque) {
  const now = {}
  for (const prayer of PRAYERS) {
    const at = minutesOf(mosque.timings?.[prayer]?.jamat)
    if (at !== null) now[prayer] = clockOf(at)
  }
  if (mosque.maghribOffsetMinutes != null) now.Maghrib = SUNSET
  const juma = minutesOf(mosque.jumaTimings.namaz)
  if (juma !== null) now.Juma = clockOf(juma)
  return now
}

/** The cleaned times, or `{ error }`. */
function timesFrom(body, asked) {
  const times = {}
  for (const name of asked) {
    const value = body?.times?.[name]
    if (value == null || value === '') continue
    if (name === 'Maghrib' && value === SUNSET) {
      times[name] = SUNSET
      continue
    }
    const at = minutesOf(value)
    if (at === null || at < WINDOWS[name][0] || at > WINDOWS[name][1]) return { error: `Please check the ${name} time.` }
    times[name] = clockOf(at)
  }
  if (!Object.keys(times).length) return { error: 'Add at least one time.' }
  let last = 0
  for (const prayer of PRAYERS) {
    const at = minutesOf(times[prayer])
    if (at === null) continue
    if (at <= last) return { error: `Please check the ${prayer} time.` }
    last = at
  }
  return { times }
}

/** Someone standing in a mosque sends the jamaat times on its board. A second try replaces the first. */
export async function reportTimes(client, user, mosqueDbId, body) {
  const [lat, lng, accuracy] = [number(body?.lat), number(body?.lng), number(body?.accuracy)]
  if (lat === null || lng === null || accuracy === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return { status: 400, error: 'Your place could not be read. Please try again.' }
  }
  if (accuracy < 0 || accuracy > MAX_ACCURACY_M) return { status: 400, error: 'The GPS signal is too weak here. Please try again outside.' }
  const mosque = await fetchMosqueById(client, mosqueDbId)
  if (!mosque?.isActive) return { status: 404, error: 'Mosque not found' }
  const away = metres(Number(mosque.lat), Number(mosque.lng), lat, lng)
  if (away > MAX_AWAY_M) {
    return { status: 400, error: 'You seem to be away from this mosque. If you are at its gate, the map pin is wrong: please correct the pin first.' }
  }
  const { rows: flags } = await client.query(`SELECT no_juma FROM mosques WHERE id = $1`, [mosqueDbId])
  const asked = askedOf(mosque, Boolean(flags[0]?.no_juma))
  const now = shownNow(mosque)
  const checked = mosque.timesCheckedAt ? new Date(mosque.timesCheckedAt).getTime() : 0
  if (asked.every((name) => now[name]) && Date.now() - checked < FRESH_DAYS * DAY_MS) {
    return { status: 409, error: 'The times of this mosque were checked a short time ago. If one is wrong, please suggest a correction.' }
  }
  const { times, error } = timesFrom(body, asked)
  if (error) return { status: 400, error }

  const { rows: waiting } = await client.query(`SELECT mosque_id FROM mosque_time_reports WHERE user_id = $1`, [user.sub])
  const again = waiting.some((row) => String(row.mosque_id) === String(mosqueDbId))
  if (!again && waiting.length >= MAX_WAITING) return { status: 429, error: 'Many of your times are waiting. Please wait until they are checked.' }
  await client.query(`DELETE FROM mosque_time_reports WHERE mosque_id = $1 AND user_id = $2`, [mosqueDbId, user.sub])
  // Only how far away they stood is kept, not the place.
  await client.query(
    `INSERT INTO mosque_time_reports (id, mosque_id, user_id, times, away_m) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (mosque_id, user_id) DO NOTHING`,
    [randomUUID(), mosqueDbId, user.sub, JSON.stringify(times), Math.round(away)],
  )
  if (!again) {
    try {
      const ids = (await reviewerIds(client, mosqueDbId, 'times')).filter((id) => String(id) !== String(user.sub))
      await notifyUsers(client, ids, mosqueDbId, {
        type: 'correction',
        title: `Namaz times for ${mosque.name}`.slice(0, 255),
        body: 'A visitor sent the times from the board. Please check them.',
      })
    } catch (err) {
      console.warn('[notify] board times failed', err instanceof Error ? err.message : err)
    }
  }
  return { sent: true }
}

const readTimes = (raw) => {
  try {
    return (typeof raw === 'string' ? JSON.parse(raw) : raw) ?? {}
  } catch {
    return {}
  }
}
/** Two people agree when nothing they both sent differs. */
const agree = (a, b) => {
  const both = Object.keys(a).filter((name) => b[name])
  return both.length > 0 && both.every((name) => a[name] === b[name])
}

/** Reports waiting at one mosque, or for the app owner: those nobody else can answer, and those left too long. */
export async function listTimeReports(client, mosqueDbId = null) {
  const { rows } = await client.query(
    `SELECT r.id, r.mosque_id, r.times, r.away_m, r.created_at, u.full_name FROM mosque_time_reports r
     INNER JOIN users u ON u.id = r.user_id${mosqueDbId ? ' WHERE r.mosque_id = $1' : ''}
     ORDER BY r.created_at DESC LIMIT 300`,
    mosqueDbId ? [mosqueDbId] : [],
  )
  let shown = rows
  const managed = new Set()
  if (!mosqueDbId) {
    const { rows: staff } = await client.query(
      `SELECT a.mosque_id, a.permissions, a.is_main FROM mosque_assignments a INNER JOIN users u ON u.id = a.user_id WHERE u.is_active = TRUE`,
    )
    for (const row of staff) if (permissionsOf(row).includes('times')) managed.add(String(row.mosque_id))
    const late = Date.now() - OWNER_AFTER_DAYS * DAY_MS
    shown = rows.filter((r) => !managed.has(String(r.mosque_id)) || new Date(r.created_at).getTime() < late)
  }
  const mosques = new Map()
  const reports = []
  for (const row of shown) {
    const key = String(row.mosque_id)
    if (!mosques.has(key)) mosques.set(key, await fetchMosqueById(client, row.mosque_id))
    const mosque = mosques.get(key)
    const times = readTimes(row.times)
    reports.push({
      id: String(row.id),
      mosqueName: mosque.name,
      area: [mosque.area, mosque.city].filter((part, i, all) => part && all.indexOf(part) === i).join(', '),
      times,
      now: shownNow(mosque),
      same: rows.filter((other) => other !== row && String(other.mosque_id) === key && agree(times, readTimes(other.times))).length,
      awayM: Number(row.away_m),
      by: String(row.full_name || '').trim().split(/\s+/)[0] || '',
      late: managed.has(key),
      createdAt: new Date(row.created_at).toISOString(),
    })
  }
  return reports
}

async function saveTimes(client, mosque, times) {
  const slots = {}
  for (const prayer of PRAYERS) {
    const jamat = times[prayer]
    if (!jamat || jamat === SUNSET) continue
    const old = mosque.timings?.[prayer] ?? {}
    // An azan that no longer fits the new jamaat is taken off rather than shown wrong.
    const gap = minutesOf(jamat) - (minutesOf(old.azan) ?? -Infinity)
    slots[prayer] = { start: old.start || '', azan: gap >= 0 && gap <= 60 ? old.azan : '', jamat, end: old.end || '' }
  }
  await upsertMosqueTimings(client, mosque.dbId, slots)
  if (times.Maghrib === SUNSET && mosque.maghribOffsetMinutes == null) {
    // A saved clock time would be used in place of the one worked out from sunset.
    await upsertMosqueTimings(client, mosque.dbId, { Maghrib: { azan: '', jamat: '' } })
    await saveMaghribOffset(client, mosque.dbId, SUNSET_AZAN_AFTER)
  } else if (times.Maghrib && times.Maghrib !== SUNSET) {
    await saveMaghribOffset(client, mosque.dbId, null)
  }
  if (times.Juma) {
    const at = minutesOf(times.Juma)
    const old = mosque.jumaTimings
    const fits = (clock) => {
      const gap = at - (minutesOf(clock) ?? -Infinity)
      return gap >= 0 && gap <= 90 ? clock : ''
    }
    const session = { azan: fits(old.azan), khutba: fits(old.khutba), namaz: times.Juma }
    await client.query(`UPDATE mosques SET juma_khutba = $2, juma_namaz = $3, juma_sessions = $4, updated_at = NOW() WHERE id = $1`, [
      mosque.dbId, session.khutba || null, session.namaz, JSON.stringify([session]),
    ])
  }
}

/** Uses the times or throws them away. For the mosque's own admins who may change times, and the app owner. */
export async function decideTimes(client, user, id, use) {
  const gone = { status: 404, error: 'These times are no longer waiting.' }
  if (!/^[0-9a-f-]{36}$/i.test(String(id))) return gone
  const { rows: found } = await client.query(`SELECT mosque_id FROM mosque_time_reports WHERE id = $1`, [id])
  if (!found[0]) return gone
  const mosqueDbId = found[0].mosque_id
  const refused = await denied(client, user, mosqueDbId, 'times')
  if (refused) return { status: 403, error: refused }

  const thanked = []
  let mosque = null
  await client.query('BEGIN')
  try {
    const { rows } = await client.query(`DELETE FROM mosque_time_reports WHERE id = $1 RETURNING user_id, times`, [id])
    if (!rows[0] || !use) {
      await client.query('COMMIT')
      return rows[0] ? { ok: true } : gone
    }
    await saveTimes(client, await fetchMosqueById(client, mosqueDbId), readTimes(rows[0].times))
    thanked.push(rows[0].user_id)
    mosque = await fetchMosqueById(client, mosqueDbId)
    // Others who sent the same are answered by this too.
    const now = shownNow(mosque)
    const { rows: others } = await client.query(`SELECT id, user_id, times FROM mosque_time_reports WHERE mosque_id = $1`, [mosqueDbId])
    for (const other of others) {
      if (!Object.entries(readTimes(other.times)).every(([name, time]) => now[name] === time)) continue
      await client.query(`DELETE FROM mosque_time_reports WHERE id = $1`, [other.id])
      thanked.push(other.user_id)
    }
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  }
  const own = (await adminIdsWith(client, mosqueDbId, 'times')).some((adminId) => String(adminId) === String(user.sub))
  await markTimesChecked(client, mosqueDbId, own ? user.sub : null)
  // The app owner has not seen the board, so people are told where the times came from.
  if (!own) await client.query(`UPDATE mosques SET times_from_visitor = TRUE WHERE id = $1`, [mosqueDbId])
  try {
    await notifyUsers(client, thanked, mosqueDbId, {
      type: 'correction',
      title: mosque.name,
      body: 'Thank you. The namaz times you sent are now shown to everyone.',
    })
    await notifyMosqueSubscribers(client, mosqueDbId, {
      type: 'timings',
      title: `${mosque.name}: prayer timings updated`,
      body: 'Jamat (or Juma) timings were changed. Open the app to see the latest schedule.',
    })
  } catch (err) {
    console.warn('[notify] board times thank-you failed', err instanceof Error ? err.message : err)
  }
  return { ok: true }
}
