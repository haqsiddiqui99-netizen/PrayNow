import { randomUUID } from 'node:crypto'
import { getLiveSessionForMosque, oneStartAtATime } from './liveAzanSessions.js'

/** What a mosque's admins have already done for a prayer, so two of them don't give one azan or alert twice. */

const PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha', 'Taraweeh']
/** Longer than any one prayer lasts and shorter than a day, so each day starts fresh. */
const SAME_PRAYER_MS = 12 * 60 * 60 * 1000
/** A shorter one was a test or a dropped call. */
const REAL_AZAN_MS = 60 * 1000

export function knownPrayer(name) {
  const wanted = String(name || '').trim().toLowerCase()
  return PRAYERS.find((p) => p.toLowerCase() === wanted) || null
}

function entry(prayer, at, row, userId) {
  return { prayer, at: new Date(at).toISOString(), name: row.full_name || '', mine: String(row.user_id) === String(userId) }
}

/** The latest of each prayer; rows come newest first. */
function latest(entries) {
  return entries.filter((e, i) => e.prayer && entries.findIndex((x) => x.prayer === e.prayer) === i)
}

export async function azanDone(client, mosqueDbId, userId) {
  // Also closes an azan whose phone went silent.
  await getLiveSessionForMosque(client, mosqueDbId)
  const since = new Date(Date.now() - SAME_PRAYER_MS)
  const { rows: azans } = await client.query(
    `SELECT s.prayer_name, s.started_at, s.ended_at, s.last_seen_at, s.end_reason, s.started_by AS user_id, u.full_name
     FROM mosque_live_azan_sessions s LEFT JOIN users u ON u.id = s.started_by
     WHERE s.mosque_id = $1 AND s.kind = 'azan' AND s.status = 'ended' AND s.started_at > $2
     ORDER BY s.started_at DESC`,
    [mosqueDbId, since],
  )
  const { rows: alerts } = await client.query(
    `SELECT a.prayer_name, a.sent_at, a.sent_by AS user_id, u.full_name
     FROM mosque_azan_alerts a LEFT JOIN users u ON u.id = a.sent_by
     WHERE a.mosque_id = $1 AND a.sent_at > $2
     ORDER BY a.sent_at DESC`,
    [mosqueDbId, since],
  )
  const heard = (row) => {
    const end = row.end_reason === 'lost' && row.last_seen_at ? row.last_seen_at : row.ended_at
    return end ? new Date(end).getTime() - new Date(row.started_at).getTime() : 0
  }
  return {
    given: latest(azans.filter((r) => heard(r) >= REAL_AZAN_MS).map((r) => entry(knownPrayer(r.prayer_name), r.started_at, r, userId))),
    alerted: latest(alerts.map((r) => entry(knownPrayer(r.prayer_name), r.sent_at, r, userId))),
  }
}

/** Tells followers once per prayer. `send` does the telling; returns { already } when someone has done it. */
export function alertOnce(client, { mosqueDbId, userId, prayer }, send) {
  return oneStartAtATime(`alert:${mosqueDbId}`, async () => {
    const already = prayer && (await azanDone(client, mosqueDbId, userId)).alerted.find((a) => a.prayer === prayer)
    if (already) return { already }
    const result = await send()
    if (prayer) {
      await client.query(
        'INSERT INTO mosque_azan_alerts (id, mosque_id, prayer_name, sent_by, sent_at) VALUES ($1, $2, $3, $4, $5)',
        [randomUUID(), mosqueDbId, prayer, userId, new Date()],
      )
    }
    return { result }
  })
}
