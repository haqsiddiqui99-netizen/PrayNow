import { Router } from 'express'
import { getPool, withClient } from '../db/pool.js'
import { authMiddleware, requireRole } from '../middleware/auth.js'
import { buildAgoraCredentials } from '../services/agora.js'
import { sessionSecondsLeft } from '../services/liveAzanSessions.js'
import { liveAzanChanged } from '../services/liveWatch.js'
import {
  KEEP_MS,
  announcementNotice,
  announcementState,
  deleteAnnouncement,
  keepAnnouncement,
  removeAnnouncement,
  saveAnnouncementRecording,
  startAnnouncement,
} from '../services/mosqueAnnouncements.js'
import { resolveMosqueDbId, userCanManageMosque } from '../services/mosques.js'
import { notifyMosqueSubscribers } from '../services/notifications.js'

const router = Router()
const pool = getPool()
const isUuid = (value) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(value || ''))
/** One minute of speech is well under 1 MB; base64 adds a third. */
const MAX_AUDIO_B64 = 3 * 1024 * 1024
const notFound = { error: 'Announcement not found', status: 404 }

/** Runs `fn` with a database client and sends what it returns; `{ error, status }` becomes an error reply. */
const handle = (label, fn) => async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const result = await fn(client, req)
    if (result.error) return res.status(result.status || 400).json({ error: result.error })
    res.json(result)
  } catch (err) {
    console.error(`${label} failed`, err)
    if (!res.headersSent) res.status(500).json({ error: 'Something went wrong. Please try again.' })
  } finally {
    client.release()
  }
}

const manager = [authMiddleware, requireRole('admin', 'mosque_manager')]
const forManaged = (label, fn) =>
  handle(label, async (client, req) => {
    const mosqueDbId = await resolveMosqueDbId(client, req.params.id)
    if (!mosqueDbId) return { error: 'Mosque not found', status: 404 }
    if (!(await userCanManageMosque(client, req.user.sub, req.user.role, mosqueDbId))) {
      return { error: 'Not assigned to this mosque', status: 403 }
    }
    if (req.params.sessionId && !isUuid(req.params.sessionId)) return notFound
    return fn(client, mosqueDbId, req)
  })

// --- Mosque admin. The heartbeat and stop calls are the same as for the azan. ---

router.get(
  '/manager/mosques/:id/live-announcement',
  manager,
  forManaged('Announcement state', (client, mosqueDbId) => announcementState(client, mosqueDbId)),
)

router.post(
  '/manager/mosques/:id/live-announcement/start',
  manager,
  forManaged('Announcement start', async (client, mosqueDbId, req) => {
    const result = await startAnnouncement(client, { mosqueDbId, userId: req.user.sub })
    if (result.error) return result
    const { session } = result
    void liveAzanChanged()
    // Telling many followers takes a moment, and the admin has only a minute.
    void tellFollowers(mosqueDbId, session.id, req.user.sub)
    return { session, agora: buildAgoraCredentials(session.channel, 'publisher', 0, sessionSecondsLeft(session)) }
  }),
)

async function tellFollowers(mosqueDbId, sessionId, speakerId) {
  try {
    await withClient(async (client) => {
      const { rows } = await client.query('SELECT name FROM mosques WHERE id = $1', [mosqueDbId])
      await notifyMosqueSubscribers(client, mosqueDbId, {
        ...announcementNotice(rows[0]?.name || ''),
        sessionId,
        expiresAt: new Date(Date.now() + KEEP_MS),
        exceptUserId: speakerId,
      })
    })
  } catch (err) {
    console.error('Announcement fan-out failed', err)
  }
}

router.post(
  '/manager/mosques/:id/live-announcement/:sessionId/recording',
  manager,
  forManaged('Announcement recording', async (client, mosqueDbId, req) => {
    const audio = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.replace(/\s/g, '') : ''
    const mime = String(req.body?.mime || 'audio/aac').slice(0, 64)
    if (audio.length < 1000) return { error: 'Recording is empty' }
    if (audio.length > MAX_AUDIO_B64 || !/^[A-Za-z0-9+/=]+$/.test(audio)) return { error: 'Recording is too long or unreadable' }
    if (!/^audio\/[\w.+-]+(;\s*[\w=.-]+)*$/.test(mime)) return { error: 'Recording must be audio' }
    return saveAnnouncementRecording(client, { mosqueDbId, sessionId: req.params.sessionId, mime, audio })
  }),
)

router.delete(
  '/manager/mosques/:id/live-announcement/:sessionId',
  manager,
  forManaged('Announcement delete', async (client, mosqueDbId, req) => {
    const result = await deleteAnnouncement(client, { mosqueDbId, sessionId: req.params.sessionId })
    void liveAzanChanged()
    return result
  }),
)

// --- Listeners: "Save" or "Remove" ---

const forListener = (label, fn) => [
  authMiddleware,
  handle(label, (client, req) =>
    isUuid(req.params.sessionId) ? fn(client, { sessionId: req.params.sessionId, userId: req.user.sub }) : notFound,
  ),
]

router.post('/me/live-announcements/:sessionId/save', forListener('Announcement save', keepAnnouncement))
router.delete('/me/live-announcements/:sessionId', forListener('Announcement remove', removeAnnouncement))

export default router
