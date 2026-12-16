import { randomUUID } from 'node:crypto'
import { channelForMosque } from './agora.js'
import { closeAllListens } from './azanUsage.js'

/**
 * Live azan session state management.
 * A mosque has at most one 'live' session at a time.
 */

/** Return the active (live) session for a mosque, or null. */
export async function getLiveSessionForMosque(client, mosqueDbId) {
  const { rows } = await client.query(
    `SELECT * FROM mosque_live_azan_sessions
     WHERE mosque_id = $1 AND status = 'live'
     ORDER BY started_at DESC LIMIT 1`,
    [mosqueDbId],
  )
  return rows[0] || null
}

/**
 * Start (or return the existing) live session for a mosque.
 * Ends any stale live sessions for the same mosque first.
 */
export async function startSession(client, { mosqueDbId, prayerName = null, userId = null }) {
  await closeAllListens(client, mosqueDbId)
  await client.query(
    `UPDATE mosque_live_azan_sessions
     SET status = 'ended', ended_at = NOW()
     WHERE mosque_id = $1 AND status = 'live'`,
    [mosqueDbId],
  )

  const id = randomUUID()
  const channel = channelForMosque(mosqueDbId)
  const { rows } = await client.query(
    `INSERT INTO mosque_live_azan_sessions (id, mosque_id, prayer_name, channel, started_by, status)
     VALUES ($1, $2, $3, $4, $5, 'live')
     RETURNING *`,
    [id, mosqueDbId, prayerName, channel, userId],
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
  return rows[0] || null
}

/** All currently live sessions joined with mosque details. */
export async function getLiveSessions(client) {
  const { rows } = await client.query(
    `SELECT s.id, s.channel, s.prayer_name, s.listeners, s.started_at,
            m.id AS mosque_db_id, m.legacy_id, m.name AS mosque_name, m.area, m.city,
            m.lat, m.lng
     FROM mosque_live_azan_sessions s
     INNER JOIN mosques m ON m.id = s.mosque_id
     WHERE s.status = 'live'
     ORDER BY s.started_at DESC`,
  )
  return rows.map((r) => ({
    sessionId: r.id,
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
