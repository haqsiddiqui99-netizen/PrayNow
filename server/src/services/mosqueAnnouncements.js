import { randomUUID } from 'node:crypto'
import { getLiveSessionForMosque, startSession } from './liveAzanSessions.js'

/**
 * One-minute live announcements after the azan. Each follower gets one inbox entry when it starts.
 * The recording is stored once and found through the session, so the same entry becomes a voice note.
 */

/** An announcement can start this long after the azan ends. */
const OPEN_AFTER_AZAN_MS = 30 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
/** How long the voice note stays when the user does nothing, and when they save it. */
export const KEEP_MS = DAY_MS
export const KEEP_SAVED_MS = 7 * DAY_MS
/** A recording can still arrive this long after the announcement, for a slow phone. */
const UPLOAD_WITHIN_MS = 60 * 60 * 1000

const fail = (error, status = 400) => ({ error, status })

/** When the announcement button should disappear, or null when it should not show. */
async function openUntil(client, mosqueDbId) {
  if (await getLiveSessionForMosque(client, mosqueDbId)) return null
  const { rows } = await client.query(
    `SELECT ended_at FROM mosque_live_azan_sessions
     WHERE mosque_id = $1 AND kind = 'azan' AND ended_at IS NOT NULL ORDER BY started_at DESC LIMIT 1`,
    [mosqueDbId],
  )
  if (!rows[0]) return null
  const until = new Date(rows[0].ended_at).getTime() + OPEN_AFTER_AZAN_MS
  return until > Date.now() ? new Date(until) : null
}

const notePath = (id) => (id ? `/api/voice-notes/${id}` : null)

async function noteOf(client, sessionId) {
  const { rows } = await client.query('SELECT id FROM mosque_voice_notes WHERE session_id = $1', [sessionId])
  return rows[0]?.id ?? null
}

async function announcementById(client, sessionId, mosqueDbId = null) {
  const { rows } = await client.query(
    `SELECT id, mosque_id, status, started_at, end_reason FROM mosque_live_azan_sessions WHERE id = $1 AND kind = 'announcement'`,
    [sessionId],
  )
  const found = rows[0]
  if (!found || found.end_reason === 'deleted' || (mosqueDbId && found.mosque_id !== mosqueDbId)) return null
  return found
}

/** For the mosque admin: until when a new one can start, and the latest one of the last day. */
export async function announcementState(client, mosqueDbId) {
  const { rows } = await client.query(
    `SELECT id, status, started_at, end_reason FROM mosque_live_azan_sessions
     WHERE mosque_id = $1 AND kind = 'announcement' AND started_at > $2 ORDER BY started_at DESC`,
    [mosqueDbId, new Date(Date.now() - DAY_MS)],
  )
  const last = rows.find((row) => row.status === 'ended' && row.end_reason !== 'deleted')
  return {
    openUntil: await openUntil(client, mosqueDbId),
    last: last ? { sessionId: last.id, startedAt: last.started_at, voiceNotePath: notePath(await noteOf(client, last.id)) } : null,
  }
}

export async function startAnnouncement(client, { mosqueDbId, userId }) {
  if (!(await openUntil(client, mosqueDbId))) {
    return fail('An announcement can be made in the 30 minutes after the azan.', 409)
  }
  return { session: await startSession(client, { mosqueDbId, userId, heartbeat: true, kind: 'announcement' }) }
}

/** Saves the recording once. Everyone's inbox entry plays it from then on. */
export async function saveAnnouncementRecording(client, { mosqueDbId, sessionId, mime, audio }) {
  const found = await announcementById(client, sessionId, mosqueDbId)
  if (!found) return fail('This announcement was deleted', 404)
  if (Date.now() - new Date(found.started_at).getTime() > UPLOAD_WITHIN_MS) return fail('This announcement is too old')
  const existing = await noteOf(client, sessionId)
  if (existing) return { voiceNotePath: notePath(existing) }
  const id = randomUUID()
  await client.query(
    `INSERT INTO mosque_voice_notes (id, mosque_id, mime, audio, session_id) VALUES ($1, $2, $3, $4, $5)`,
    [id, mosqueDbId, mime, audio, sessionId],
  )
  return { voiceNotePath: notePath(id) }
}

/** The mosque takes an announcement back: gone from every inbox, recording included. */
export async function deleteAnnouncement(client, { mosqueDbId, sessionId }) {
  const found = await announcementById(client, sessionId, mosqueDbId)
  if (!found) return fail('Announcement not found', 404)
  // Marked first, so an upload or a "Save" still on its way is refused.
  await client.query(
    `UPDATE mosque_live_azan_sessions SET status = 'ended', ended_at = COALESCE(ended_at, NOW()), end_reason = 'deleted' WHERE id = $1`,
    [sessionId],
  )
  await client.query('DELETE FROM notifications WHERE session_id = $1', [sessionId])
  await client.query('DELETE FROM mosque_voice_notes WHERE session_id = $1', [sessionId])
  return { ok: true }
}

/** "Save": keeps it 7 days from now. People who listened without following the mosque get an entry too. */
export async function keepAnnouncement(client, { sessionId, userId }) {
  const found = await announcementById(client, sessionId)
  if (!found) return fail('This announcement is no longer available', 404)
  const expiresAt = new Date(Date.now() + KEEP_SAVED_MS)
  const { rows } = await client.query(
    `UPDATE notifications SET kept = TRUE, expires_at = $3, read_at = COALESCE(read_at, NOW())
     WHERE session_id = $1 AND user_id = $2 RETURNING id`,
    [sessionId, userId, expiresAt],
  )
  if (!rows[0]) {
    if (Date.now() - new Date(found.started_at).getTime() > KEEP_MS) return fail('This announcement is no longer available', 404)
    const { rows: mosque } = await client.query('SELECT name FROM mosques WHERE id = $1', [found.mosque_id])
    const notice = announcementNotice(mosque[0]?.name || '')
    await client.query(
      `INSERT INTO notifications (id, user_id, mosque_id, type, title, body, session_id, expires_at, kept, read_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, NOW())`,
      [randomUUID(), userId, found.mosque_id, notice.type, notice.title, notice.body, sessionId, expiresAt],
    )
  }
  return { ok: true, expiresAt }
}

/** "Remove": only this user's entry. */
export async function removeAnnouncement(client, { sessionId, userId }) {
  await client.query('DELETE FROM notifications WHERE session_id = $1 AND user_id = $2', [sessionId, userId])
  return { ok: true }
}

export function announcementNotice(mosqueName) {
  return {
    type: 'live_announcement',
    title: `Announcement from ${mosqueName}`.slice(0, 255),
    body: 'Listen live, or play it here for 1 day.',
  }
}

/** Deletes entries whose time is up, then recordings that nobody has any more. */
export async function pruneAnnouncements(client) {
  const now = Date.now()
  await client.query('DELETE FROM notifications WHERE expires_at IS NOT NULL AND expires_at <= $1', [new Date(now)])
  const { rows: old } = await client.query(
    'SELECT id, session_id FROM mosque_voice_notes WHERE session_id IS NOT NULL AND created_at <= $1',
    [new Date(now - KEEP_MS)],
  )
  for (const note of old) {
    const { rows: used } = await client.query('SELECT id FROM notifications WHERE session_id = $1 LIMIT 1', [note.session_id])
    if (!used[0]) await client.query('DELETE FROM mosque_voice_notes WHERE id = $1', [note.id])
  }
}
