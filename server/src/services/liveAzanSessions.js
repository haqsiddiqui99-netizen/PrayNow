import { randomUUID } from 'node:crypto'
import { channelForMosque } from './agora.js'
import { closeAllListens } from './azanUsage.js'

/**
 * Live azan session state management.
 * A mosque has at most one 'live' session at a time.
 */

/** Hard limit for one azan, above the app's own limit. It also covers older apps, which send no heartbeat. */
export const MAX_SESSION_MS = 10 * 60 * 1000
/** An announcement is one minute; the app stops it. The rest is for connecting, and for a phone that hangs. */
const MAX_ANNOUNCEMENT_MS = 75 * 1000
const limitOf = (session) => (session.kind === 'announcement' ? MAX_ANNOUNCEMENT_MS : MAX_SESSION_MS)
/** The admin's app was closed, switched off or lost its network: no heartbeat for this long. */
export const LOST_AFTER_MS = 15 * 1000

/** Seconds this session may still run. Agora passes last no longer, so Agora cuts the sound itself. */
export function sessionSecondsLeft(session) {
  const left = new Date(session.started_at).getTime() + limitOf(session) - Date.now()
  return Math.max(30, Math.ceil(left / 1000))
}

/** Ends sessions past the limit or gone silent. Run before reading live sessions, so none can stay live for hours. */
export async function endExpiredSessions(client) {
  const { rows } = await client.query(
    `SELECT id, kind, started_at, last_seen_at FROM mosque_live_azan_sessions WHERE status = 'live'`,
  )
  const now = Date.now()
  for (const row of rows) {
    const limit = new Date(row.started_at).getTime() + limitOf(row)
    const seen = row.last_seen_at ? new Date(row.last_seen_at).getTime() : null
    const over = now >= limit
    const lost = seen != null && now - seen >= LOST_AFTER_MS
    if (!over && !lost) continue
    const endedAt = new Date(lost ? Math.min(seen + LOST_AFTER_MS, limit) : limit)
    // Checked again in the UPDATE, in case a heartbeat arrived meanwhile.
    const { rows: ended } = await client.query(
      `UPDATE mosque_live_azan_sessions SET status = 'ended', ended_at = $2, end_reason = $3
       WHERE id = $1 AND status = 'live' AND ($4::boolean OR last_seen_at <= $5) RETURNING id`,
      [row.id, endedAt, over ? 'limit' : 'lost', over, new Date(now - LOST_AFTER_MS)],
    )
    if (!ended[0]) continue
    await client.query('UPDATE azan_listens SET left_at = $2 WHERE session_id = $1 AND left_at IS NULL', [row.id, new Date(now)])
  }
}

/**
 * The admin's app is still broadcasting. Returns false when this azan is over for good.
 * A short network drop must not cut an azan, so one ended as 'lost' goes live again.
 */
export async function beatSession(client, { mosqueDbId, sessionId }) {
  await endExpiredSessions(client)
  const { rows } = await client.query(
    'SELECT id, kind, status, end_reason, started_at FROM mosque_live_azan_sessions WHERE mosque_id = $1 ORDER BY started_at DESC LIMIT 1',
    [mosqueDbId],
  )
  const latest = rows[0]
  if (!latest || latest.id !== sessionId) return false
  if (latest.status !== 'live' && latest.end_reason !== 'lost') return false
  if (Date.now() - new Date(latest.started_at).getTime() >= limitOf(latest)) return false
  // The same condition again, so a stop arriving at this moment wins.
  const { rows: alive } = await client.query(
    `UPDATE mosque_live_azan_sessions SET status = 'live', ended_at = NULL, end_reason = NULL, last_seen_at = $2
     WHERE id = $1 AND (status = 'live' OR end_reason = 'lost') RETURNING id`,
    [sessionId, new Date()],
  )
  return Boolean(alive[0])
}

/** Return the active (live) session for a mosque, or null. */
export async function getLiveSessionForMosque(client, mosqueDbId) {
  await endExpiredSessions(client)
  const { rows } = await client.query(
    `SELECT * FROM mosque_live_azan_sessions
     WHERE mosque_id = $1 AND status = 'live'
     ORDER BY started_at DESC LIMIT 1`,
    [mosqueDbId],
  )
  return rows[0] || null
}

const starting = new Map()

/** Two people tapping start together: the second waits, then sees that the first is live. */
export async function oneStartAtATime(mosqueDbId, fn) {
  const key = String(mosqueDbId)
  const run = (starting.get(key) ?? Promise.resolve()).catch(() => {}).then(fn)
  starting.set(key, run)
  try {
    return await run
  } finally {
    if (starting.get(key) === run) starting.delete(key)
  }
}

/** What is on air at a mosque and who started it, for the mosque's own admins. Null when nothing is. */
export async function onAirAt(client, mosqueDbId, userId) {
  const session = await getLiveSessionForMosque(client, mosqueDbId)
  if (!session) return null
  const { rows } = session.started_by ? await client.query('SELECT full_name FROM users WHERE id = $1', [session.started_by]) : { rows: [] }
  return {
    kind: session.kind,
    prayerName: session.prayer_name || null,
    name: rows[0]?.full_name || '',
    // A session with no starter saved cannot be anyone else's.
    mine: !session.started_by || String(session.started_by) === String(userId),
  }
}

/** Starts the azan, unless someone else is on air. The same person starting again replaces their own. */
export function startAzan(client, { mosqueDbId, userId, ...rest }) {
  return oneStartAtATime(mosqueDbId, async () => {
    const onAir = await onAirAt(client, mosqueDbId, userId)
    if (onAir && !onAir.mine) {
      const who = onAir.name || 'Someone else'
      return {
        error: onAir.kind === 'azan' ? `${who} is already giving the azan. You can start when it ends.` : `${who} is making an announcement. You can start when it ends.`,
        onAir,
      }
    }
    return { session: await startSession(client, { mosqueDbId, userId, ...rest }) }
  })
}

/**
 * Start (or return the existing) live session for a mosque.
 * Ends any stale live sessions for the same mosque first.
 */
export async function startSession(client, { mosqueDbId, prayerName = null, userId = null, heartbeat = false, kind = 'azan' }) {
  await closeAllListens(client, mosqueDbId)
  await client.query(
    `UPDATE mosque_live_azan_sessions
     SET status = 'ended', ended_at = NOW()
     WHERE mosque_id = $1 AND status = 'live'`,
    [mosqueDbId],
  )

  const id = randomUUID()
  const channel = channelForMosque(mosqueDbId)
  // The server's clock, not the database's: the 15-second and 10-minute rules compare against it.
  const now = new Date()
  const { rows } = await client.query(
    `INSERT INTO mosque_live_azan_sessions (id, mosque_id, prayer_name, channel, started_by, status, last_seen_at, started_at, kind)
     VALUES ($1, $2, $3, $4, $5, 'live', $6, $7, $8)
     RETURNING *`,
    [id, mosqueDbId, prayerName, channel, userId, heartbeat ? now : null, now, kind],
  )
  return rows[0]
}

/** End the live session for a mosque, optionally attaching a recording URL. */
export async function stopSession(client, { mosqueDbId, recordingUrl = null }) {
  await closeAllListens(client, mosqueDbId)
  const { rows } = await client.query(
    `UPDATE mosque_live_azan_sessions
     SET status = 'ended', ended_at = NOW(),
         recording_url = COALESCE($2, recording_url)
     WHERE mosque_id = $1 AND status = 'live'
     RETURNING *`,
    [mosqueDbId, recordingUrl],
  )
  // Stopped by hand: a late heartbeat must not bring back one that was marked lost.
  await client.query("UPDATE mosque_live_azan_sessions SET end_reason = NULL WHERE mosque_id = $1 AND end_reason = 'lost'", [mosqueDbId])
  return rows[0] || null
}

/** All currently live sessions joined with mosque details. */
export async function getLiveSessions(client) {
  await endExpiredSessions(client)
  const { rows } = await client.query(
    `SELECT s.id, s.kind, s.channel, s.prayer_name, s.listeners, s.started_at,
            m.id AS mosque_db_id, m.legacy_id, m.name AS mosque_name, m.area, m.city,
            m.lat, m.lng
     FROM mosque_live_azan_sessions s
     INNER JOIN mosques m ON m.id = s.mosque_id
     WHERE s.status = 'live'
     ORDER BY s.started_at DESC`,
  )
  return rows.map((r) => ({
    sessionId: r.id,
    kind: r.kind,
    mosqueId: r.legacy_id || r.mosque_db_id,
    mosqueDbId: r.mosque_db_id,
    mosqueName: r.mosque_name,
    area: r.area,
    city: r.city,
    lat: r.lat,
    lng: r.lng,
    prayerName: r.prayer_name,
    channel: r.channel,
    listeners: r.listeners,
    startedAt: r.started_at,
  }))
}

/** Someone started listening to the live broadcast. */
export async function joinLiveListener(client, mosqueDbId) {
  const { rows } = await client.query(
    `UPDATE mosque_live_azan_sessions
     SET listeners = listeners + 1
     WHERE mosque_id = $1 AND status = 'live'
     RETURNING listeners`,
    [mosqueDbId],
  )
  return rows[0]?.listeners ?? null
}

/** Someone stopped listening. Never goes below zero. */
export async function leaveLiveListener(client, mosqueDbId) {
  const { rows } = await client.query(
    `UPDATE mosque_live_azan_sessions
     SET listeners = GREATEST(listeners - 1, 0)
     WHERE mosque_id = $1 AND status = 'live'
     RETURNING listeners`,
    [mosqueDbId],
  )
  return rows[0]?.listeners ?? null
}

/** Keep a single azan file per mosque and point the latest session at it. */
export async function saveMosqueAzanRecording(client, { mosqueDbId, prayerName = null, mime, audio, recordingUrl }) {
  await client.query(
    `INSERT INTO mosque_azan_recordings (mosque_id, prayer_name, mime, audio, created_at)
     VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (mosque_id) DO UPDATE SET
       prayer_name = EXCLUDED.prayer_name,
       mime = EXCLUDED.mime,
       audio = EXCLUDED.audio,
       created_at = NOW()`,
    [mosqueDbId, prayerName, mime, audio],
  )
  await client.query(
    `UPDATE mosque_live_azan_sessions
     SET recording_url = $2
     WHERE id = (
       SELECT id FROM mosque_live_azan_sessions
       WHERE mosque_id = $1
       ORDER BY started_at DESC
       LIMIT 1
     )`,
    [mosqueDbId, recordingUrl],
  )
}

/** Metadata for the mosque's saved azan, without the audio bytes. */
export async function getMosqueAzanRecording(client, mosqueDbId) {
  const { rows } = await client.query(
    `SELECT prayer_name, mime, created_at
     FROM mosque_azan_recordings
     WHERE mosque_id = $1`,
    [mosqueDbId],
  )
  return rows[0] || null
}

/**
 * Saved azans (metadata only) for many mosques at once, by app id or legacy id.
 * Returns { id, legacyId, prayerName, recordedAt } for each mosque that has one.
 */
export async function listMosqueAzanRecordings(client, ids) {
  const clean = [...new Set(ids.map((id) => String(id).trim()).filter(Boolean))].slice(0, 200)
  if (!clean.length) return []
  const marks = clean.map((_, index) => `$${index + 1}`).join(', ')
  const { rows: mosques } = await client.query(
    `SELECT id, legacy_id FROM mosques WHERE id::text IN (${marks}) OR legacy_id IN (${marks})`,
    clean,
  )
  if (!mosques.length) return []
  const dbMarks = mosques.map((_, index) => `$${index + 1}`).join(', ')
  const { rows } = await client.query(
    `SELECT mosque_id, prayer_name, created_at FROM mosque_azan_recordings WHERE mosque_id IN (${dbMarks})`,
    mosques.map((m) => m.id),
  )
  const byId = new Map(mosques.map((m) => [String(m.id), m]))
  return rows.flatMap((row) => {
    const mosque = byId.get(String(row.mosque_id))
    return mosque ? [{ id: String(mosque.id), legacyId: mosque.legacy_id || null, prayerName: row.prayer_name, recordedAt: row.created_at }] : []
  })
}

/** Audio bytes (base64 text) for the mosque's saved azan. */
export async function getMosqueAzanAudio(client, mosqueDbId) {
  const { rows } = await client.query(
    `SELECT mime, audio FROM mosque_azan_recordings WHERE mosque_id = $1`,
    [mosqueDbId],
  )
  return rows[0] || null
}

/** The most recent ended session with a recording, for a mosque. */
export async function getLatestRecording(client, mosqueDbId) {
  const { rows } = await client.query(
    `SELECT id, recording_url, prayer_name, started_at, ended_at
     FROM mosque_live_azan_sessions
     WHERE mosque_id = $1 AND recording_url IS NOT NULL
     ORDER BY ended_at DESC NULLS LAST, started_at DESC LIMIT 1`,
    [mosqueDbId],
  )
  return rows[0] || null
}
