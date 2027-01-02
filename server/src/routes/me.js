import { deleteRecords, readRecords, recordsText, saveRecords } from '../services/userRecords.js'
import { recordDeletion } from '../services/appUsers.js'
import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { randomUUID } from 'node:crypto'
import { getPool } from '../db/pool.js'
import { authMiddleware, optionalAuthMiddleware } from '../middleware/auth.js'
import { fetchMosqueById, resolveMosqueDbId } from '../services/mosques.js'
import { showMaghribToday } from '../services/maghribSunset.js'
import {
  MAX_PHOTOS,
  MAX_PHOTO_BYTES,
  fetchPhotoWithStatus,
  insertMosqueRequest,
  isValidationError,
  listRequestsForUser,
  normalizeRequestInput,
  fetchRequestById,
  resendMosqueRequest,
} from '../services/mosqueRequests.js'
import {
  correctionFieldsFromBody,
  correctionFromRow,
  correctionLimitReason,
  correctionPermission,
  reviewerIds,
  correctionSummary,
  fetchCorrectionById,
} from '../services/mosqueCorrections.js'
import { fetchJanazaByIds } from '../services/mosqueJanaza.js'
import { notifyUsers } from '../services/notifications.js'
import { forgetDonor } from '../services/mosqueDonations.js'

const router = Router()
const pool = getPool()

async function withClient(fn) {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    return await fn(client)
  } finally {
    client.release()
  }
}

// Voice notes go to every subscriber of a mosque; the random id is the only key.
router.get('/voice-notes/:id', async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.status(404).end()
  try {
    const note = await withClient(async (client) => {
      const { rows } = await client.query(`SELECT mime, audio FROM mosque_voice_notes WHERE id = $1`, [req.params.id])
      return rows[0] || null
    })
    if (!note) return res.status(404).end()
    res.setHeader('Content-Type', note.mime || 'audio/mp4')
    res.setHeader('Cache-Control', 'private, max-age=86400')
    res.send(Buffer.from(note.audio, 'base64'))
  } catch (err) {
    console.error('voice note failed', err)
    res.status(500).end()
  }
})

const PRAYER_KEYS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']
const JAMAAT_LEADS = [0, 5, 10, 15, 30]

function remindersFromRow(row) {
  const prayers = String(row.remind_prayers || '')
    .split(',')
    .map((p) => p.trim())
    .filter((p) => PRAYER_KEYS.includes(p))
  return {
    jamaat: Boolean(row.remind_jamaat),
    lead: Number(row.jamaat_lead) || 0,
    azan: Boolean(row.remind_azan),
    leave: Boolean(row.remind_leave),
    travel: Number(row.travel_minutes) || 0,
    taraweeh: Boolean(row.remind_taraweeh),
    prayers,
  }
}

function reminderMosque(mosque) {
  if (!mosque) return null
  return { name: mosque.name, timings: showMaghribToday(mosque).timings, jumaTimings: mosque.jumaTimings, taraweeh: mosque.taraweeh, venueType: mosque.venueType }
}

function normalizeReminders(body) {
  const lead = Number(body?.lead)
  const prayers = Array.isArray(body?.prayers)
    ? PRAYER_KEYS.filter((p) => body.prayers.includes(p))
    : PRAYER_KEYS
  const travel = Math.round(Number(body?.travel))
  return {
    jamaat: Boolean(body?.jamaat),
    lead: JAMAAT_LEADS.includes(lead) ? lead : 10,
    azan: Boolean(body?.azan),
    leave: Boolean(body?.leave),
    travel: Number.isFinite(travel) ? Math.min(180, Math.max(0, travel)) : 0,
    taraweeh: Boolean(body?.taraweeh),
    prayers,
  }
}

router.get('/me/subscriptions', authMiddleware, async (req, res) => {
  try {
    const subscriptions = await withClient(async (client) => {
      const { rows } = await client.query(
        `SELECT s.mosque_id AS db_id, COALESCE(m.legacy_id::text, m.id::text) AS mosque_id,
                s.remind_jamaat, s.jamaat_lead, s.remind_azan, s.remind_prayers,
                s.remind_leave, s.travel_minutes, s.remind_taraweeh
         FROM mosque_subscriptions s
         INNER JOIN mosques m ON m.id = s.mosque_id
         WHERE s.user_id = $1`,
        [req.user.sub],
      )
      const list = []
      for (const row of rows) {
        const reminders = remindersFromRow(row)
        const wantsTimes = reminders.jamaat || reminders.azan || reminders.leave || reminders.taraweeh
        const mosque = wantsTimes ? await fetchMosqueById(client, row.db_id) : null
        list.push({ mosqueId: String(row.mosque_id), reminders, mosque: reminderMosque(mosque) })
      }
      return list
    })
    res.json({ mosqueIds: subscriptions.map((s) => s.mosqueId), subscriptions })
  } catch (err) {
    console.error('subscriptions list failed', err)
    res.status(500).json({ error: err.message || 'Failed to load subscriptions' })
  }
})

router.post('/me/subscriptions/:mosqueId', authMiddleware, async (req, res) => {
  try {
    const result = await withClient(async (client) => {
      const dbId = await resolveMosqueDbId(client, req.params.mosqueId)
      if (!dbId) return { notFound: true }
      await client.query(
        `INSERT INTO mosque_subscriptions (user_id, mosque_id)
         VALUES ($1, $2)
         ON CONFLICT (user_id, mosque_id) DO NOTHING`,
        [req.user.sub, dbId],
      )
      return { ok: true }
    })
    if (result.notFound) return res.status(404).json({ error: 'Mosque not found' })
    res.status(201).json({ ok: true, mosqueId: req.params.mosqueId })
  } catch (err) {
    console.error('subscribe failed', err)
    res.status(500).json({ error: err.message || 'Failed to subscribe' })
  }
})

router.put('/me/subscriptions/:mosqueId/reminders', authMiddleware, async (req, res) => {
  const reminders = normalizeReminders(req.body)
  try {
    const result = await withClient(async (client) => {
      const dbId = await resolveMosqueDbId(client, req.params.mosqueId)
      if (!dbId) return { notFound: true }
      await client.query(
        `INSERT INTO mosque_subscriptions
           (user_id, mosque_id, remind_jamaat, jamaat_lead, remind_azan, remind_prayers, remind_leave, travel_minutes,
            remind_taraweeh)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (user_id, mosque_id) DO UPDATE SET
           remind_jamaat = EXCLUDED.remind_jamaat,
           jamaat_lead = EXCLUDED.jamaat_lead,
           remind_azan = EXCLUDED.remind_azan,
           remind_prayers = EXCLUDED.remind_prayers,
           remind_leave = EXCLUDED.remind_leave,
           travel_minutes = EXCLUDED.travel_minutes,
           remind_taraweeh = EXCLUDED.remind_taraweeh`,
        [
          req.user.sub,
          dbId,
          reminders.jamaat,
          reminders.lead,
          reminders.azan,
          reminders.prayers.join(','),
          reminders.leave,
          reminders.travel,
          reminders.taraweeh,
        ],
      )
      return { mosque: reminderMosque(await fetchMosqueById(client, dbId)) }
    })
    if (result.notFound) return res.status(404).json({ error: 'Mosque not found' })
    res.json({ ok: true, mosqueId: req.params.mosqueId, reminders, mosque: result.mosque })
  } catch (err) {
    console.error('save reminders failed', err)
    res.status(500).json({ error: err.message || 'Failed to save reminders' })
  }
})

router.delete('/me/subscriptions/:mosqueId', authMiddleware, async (req, res) => {
  try {
    const result = await withClient(async (client) => {
      const dbId = await resolveMosqueDbId(client, req.params.mosqueId)
      if (!dbId) return { notFound: true }
      await client.query(
        `DELETE FROM mosque_subscriptions WHERE user_id = $1 AND mosque_id = $2`,
        [req.user.sub, dbId],
      )
      return { ok: true }
    })
    if (result.notFound) return res.status(404).json({ error: 'Mosque not found' })
    res.json({ ok: true })
  } catch (err) {
    console.error('unsubscribe failed', err)
    res.status(500).json({ error: err.message || 'Failed to unsubscribe' })
  }
})

router.post('/me/push-token', authMiddleware, async (req, res) => {
  const token = String(req.body?.token || '').trim()
  const platform = String(req.body?.platform || 'unknown').slice(0, 32)
  if (!token) return res.status(400).json({ error: 'token required' })
  try {
    await withClient(async (client) => {
      await client.query(
        `INSERT INTO user_push_tokens (id, user_id, token, platform, updated_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (user_id, token) DO UPDATE SET platform = EXCLUDED.platform, updated_at = NOW()`,
        [randomUUID(), req.user.sub, token, platform],
      )
    })
    res.json({ ok: true })
  } catch (err) {
    console.error('push-token failed', err)
    res.status(500).json({ error: err.message || 'Failed to save push token' })
  }
})

router.get('/me/notifications', authMiddleware, async (req, res) => {
  try {
    const rows = await withClient(async (client) => {
      const { rows: list } = await client.query(
        `SELECT n.id, n.type, n.title, n.body, n.read_at, n.created_at, COALESCE(n.voice_note_id, v.id) AS voice_note_id,
                n.session_id, n.expires_at, n.kept, n.ref_id, s.status AS session_status,
                COALESCE(m.legacy_id::text, m.id::text) AS mosque_id,
                m.name AS mosque_name
         FROM notifications n
         LEFT JOIN mosques m ON m.id = n.mosque_id
         LEFT JOIN mosque_voice_notes v ON v.session_id = n.session_id
         LEFT JOIN mosque_live_azan_sessions s ON s.id = n.session_id
         WHERE n.user_id = $1 AND (n.expires_at IS NULL OR n.expires_at > $2)
           AND (n.type <> 'janaza' OR n.expires_at IS NOT NULL OR n.created_at > $3)
         ORDER BY n.created_at DESC
         LIMIT 100`,
        // Older funeral notices have no end time; a janaza is posted at most 3 days ahead.
        [req.user.sub, new Date(), new Date(Date.now() - 3 * 24 * 60 * 60 * 1000)],
      )
      const janazaIds = [...new Set(list.filter((r) => r.type === 'janaza' && r.ref_id).map((r) => String(r.ref_id)))]
      const janaza = new Map((await fetchJanazaByIds(client, janazaIds)).map((j) => [j.id, j]))
      return list.map((r) => ({
        id: r.id,
        type: r.type,
        title: r.title,
        body: r.body,
        mosqueId: r.mosque_id ? String(r.mosque_id) : null,
        mosqueName: r.mosque_name || '',
        voiceNotePath: r.voice_note_id ? `/api/voice-notes/${r.voice_note_id}` : null,
        announcement: r.session_id
          ? { sessionId: r.session_id, live: r.session_status === 'live', expiresAt: r.expires_at, saved: Boolean(r.kept) }
          : null,
        refId: r.ref_id ? String(r.ref_id) : null,
        janaza: janaza.get(String(r.ref_id)) ?? null,
        read: Boolean(r.read_at),
        createdAt: r.created_at,
      }))
    })
    res.json({ notifications: rows, unreadCount: rows.filter((r) => !r.read).length })
  } catch (err) {
    console.error('notifications list failed', err)
    res.status(500).json({ error: err.message || 'Failed to load notifications' })
  }
})

router.post('/me/notifications/:id/read', authMiddleware, async (req, res) => {
  try {
    await withClient(async (client) => {
      await client.query(
        `UPDATE notifications SET read_at = COALESCE(read_at, NOW())
         WHERE id = $1 AND user_id = $2`,
        [req.params.id, req.user.sub],
      )
    })
    res.json({ ok: true })
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed' })
  }
})

// "Remove": only this user's entry.
router.delete('/me/notifications/:id', authMiddleware, async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.status(404).json({ error: 'Notification not found' })
  try {
    await withClient((client) =>
      client.query('DELETE FROM notifications WHERE id = $1 AND user_id = $2', [req.params.id, req.user.sub]),
    )
    res.json({ ok: true })
  } catch (err) {
    console.error('notification delete failed', err)
    res.status(500).json({ error: err.message || 'Failed' })
  }
})

// "Clear all": everything up to the newest one the user saw, so one that has just arrived stays.
router.post('/me/notifications/clear', authMiddleware, async (req, res) => {
  const until = Date.parse(typeof req.body?.until === 'string' ? req.body.until : '')
  if (Number.isNaN(until)) return res.status(400).json({ error: 'Say up to when to clear' })
  try {
    await withClient((client) =>
      // The app knows the time without its microseconds.
      client.query('DELETE FROM notifications WHERE user_id = $1 AND created_at < $2', [req.user.sub, new Date(until + 1)]),
    )
    res.json({ ok: true })
  } catch (err) {
    console.error('notifications clear failed', err)
    res.status(500).json({ error: err.message || 'Failed' })
  }
})

router.post('/me/notifications/read-all', authMiddleware, async (req, res) => {
  try {
    await withClient(async (client) => {
      await client.query(
        `UPDATE notifications SET read_at = NOW()
         WHERE user_id = $1 AND read_at IS NULL`,
        [req.user.sub],
      )
    })
    res.json({ ok: true })
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed' })
  }
})

// --- The user's own worship records, kept safe for a new phone. Only ever for the signed-in user. ---

router.get('/me/records', authMiddleware, async (req, res) => {
  try {
    res.json(await withClient((client) => readRecords(client, req.user.sub)))
  } catch (err) {
    console.error('records read failed', err.message)
    res.status(500).json({ error: 'Could not load your records' })
  }
})

router.put('/me/records', authMiddleware, async (req, res) => {
  const text = recordsText(req.body?.records)
  if (!text) return res.status(400).json({ error: 'These records cannot be saved' })
  const base = typeof req.body.base === 'string' ? req.body.base : ''
  try {
    const result = await withClient(async (client) => {
      const saved = await saveRecords(client, req.user.sub, base, text)
      return saved ? { saved } : { other: await readRecords(client, req.user.sub) }
    })
    if (result.saved) return res.json(result.saved)
    res.status(409).json(result.other)
  } catch (err) {
    console.error('records save failed', err.message)
    res.status(500).json({ error: 'Could not save your records' })
  }
})

router.delete('/me/records', authMiddleware, async (req, res) => {
  try {
    await withClient((client) => deleteRecords(client, req.user.sub))
    res.json({ ok: true })
  } catch (err) {
    console.error('records delete failed', err.message)
    res.status(500).json({ error: 'Could not delete your backup' })
  }
})

// --- User-submitted "please add this mosque" requests ---

router.get('/me/mosque-requests', authMiddleware, async (req, res) => {
  try {
    const requests = await withClient((client) => listRequestsForUser(client, req.user.sub))
    res.json({ requests, limits: { maxPhotos: MAX_PHOTOS, maxPhotoBytes: MAX_PHOTO_BYTES } })
  } catch (err) {
    console.error('mosque requests list failed', err)
    res.status(500).json({ error: err.message || 'Failed to load your requests' })
  }
})

/** Every app admin hears about a request at once: a pop-up in the open app, a phone notification otherwise. */
async function alertAppAdmins(client, senderId, input, updated) {
  try {
    const { rows } = await client.query(
      `SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE AND id <> $1`,
      [senderId],
    )
    const place = [input.area, input.city].filter(Boolean).join(', ')
    await notifyUsers(client, rows.map((r) => r.id), null, {
      type: 'request',
      title: `${updated ? 'Details added' : 'New mosque request'}: ${input.name}`.slice(0, 255),
      body: (updated
        ? `${input.ownerName} sent the details you asked for. Open Mosque requests to review it.`
        : `${place ? `${place} · ` : ''}Sent by ${input.ownerName}. Open Mosque requests to review it.`
      ).slice(0, 500),
    })
  } catch (err) {
    console.warn('[notify] mosque request alert failed', err instanceof Error ? err.message : err)
  }
}

// The sender answers "Ask for details": the updated request goes back to the app admins.
router.put('/me/mosque-requests/:id', authMiddleware, async (req, res) => {
  let input
  try {
    input = normalizeRequestInput(req.body || {})
  } catch (err) {
    if (isValidationError(err)) return res.status(400).json({ error: err.message })
    throw err
  }
  try {
    const result = await withClient(async (client) => {
      const request = await fetchRequestById(client, req.params.id)
      if (!request || String(request.submitted_by) !== String(req.user.sub)) return { status: 404, error: 'Request not found' }
      if (request.status !== 'needs_info') return { status: 409, error: 'This request is not waiting for details' }
      await resendMosqueRequest(client, request, input)
      await alertAppAdmins(client, req.user.sub, input, true)
      return { ok: true, id: request.id, status: 'pending' }
    })
    if (result.error) return res.status(result.status).json({ error: result.error })
    res.json(result)
  } catch (err) {
    if (isValidationError(err)) return res.status(400).json({ error: err.message })
    console.error('mosque request resend failed', err)
    res.status(500).json({ error: err.message || 'Failed to send the update' })
  }
})

router.post('/me/mosque-requests', authMiddleware, async (req, res) => {
  let input
  try {
    input = normalizeRequestInput(req.body || {})
  } catch (err) {
    if (isValidationError(err)) return res.status(400).json({ error: err.message })
    throw err
  }
  try {
    const id = await withClient(async (client) => {
      const requestId = await insertMosqueRequest(client, req.user.sub, input)
      await alertAppAdmins(client, req.user.sub, input, false)
      return requestId
    })
    res.status(201).json({ ok: true, id, status: 'pending' })
  } catch (err) {
    console.error('mosque request submit failed', err)
    res.status(500).json({ error: err.message || 'Failed to submit request' })
  }
})

/**
 * Photos of approved requests are public because they end up on the mosque
 * profile; anything still pending or rejected stays visible to admins only.
 */
// A follower reports a wrong time or detail; the mosque admin (or app owner) is told.
router.post('/mosques/:id/corrections', authMiddleware, async (req, res) => {
  const fields = correctionFieldsFromBody(req.body)
  if (fields.error) return res.status(400).json({ error: fields.error })
  try {
    const result = await withClient(async (client) => {
      const dbId = await resolveMosqueDbId(client, req.params.id)
      if (!dbId) return { status: 404, error: 'Mosque not found' }
      const limit = await correctionLimitReason(client, req.user.sub, dbId)
      if (limit) return { status: 429, error: limit }
      const id = randomUUID()
      await client.query(
        `INSERT INTO mosque_corrections (id, mosque_id, user_id, topic, prayer, suggestion, note)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [id, dbId, req.user.sub, fields.topic, fields.prayer, fields.suggestion, fields.note],
      )
      const row = await fetchCorrectionById(client, id)
      try {
        const reviewers = (await reviewerIds(client, dbId, correctionPermission(fields.topic))).filter((uid) => String(uid) !== String(req.user.sub))
        await notifyUsers(client, reviewers, dbId, {
          type: 'correction',
          title: `Correction for ${row.mosque_name}`.slice(0, 255),
          body: `${correctionSummary(fields)}${fields.note ? ` · ${fields.note}` : ''}`.slice(0, 500),
        })
      } catch (err) {
        console.warn('[notify] correction alert failed', err instanceof Error ? err.message : err)
      }
      return { correction: correctionFromRow(row) }
    })
    if (result.error) return res.status(result.status).json({ error: result.error })
    res.status(201).json(result)
  } catch (err) {
    console.error('correction submit failed', err)
    res.status(500).json({ error: err.message || 'Failed to send the correction' })
  }
})

/** Changes the signed-in person's own password, once they give the current one. */
router.post('/me/password', authMiddleware, async (req, res) => {
  const current = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : ''
  // Sign-in trims the password, so save it trimmed too.
  const next = typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : ''
  if (!current) return res.status(400).json({ error: 'Enter your current password' })
  if (next.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' })
  try {
    const result = await withClient(async (client) => {
      const { rows } = await client.query(`SELECT id, password_hash, is_active FROM users WHERE id = $1`, [req.user.sub])
      const user = rows[0]
      if (!user || user.is_active === false) return { status: 404, error: 'Account not found' }
      const matches =
        (await bcrypt.compare(current, user.password_hash)) || (await bcrypt.compare(current.trim(), user.password_hash))
      if (!matches) return { status: 400, error: 'Your current password is not correct' }
      const hash = await bcrypt.hash(next, 10)
      await client.query(`UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1`, [user.id, hash])
      return { status: 200 }
    })
    if (result.error) return res.status(result.status).json({ error: result.error })
    res.json({ ok: true })
  } catch (err) {
    console.error('change password failed', err)
    res.status(500).json({ error: 'Could not change the password' })
  }
})

/** Removes the signed-in account and the personal rows that point at it. */
router.delete('/me', authMiddleware, async (req, res) => {
  const password = String(req.body?.password || '')
  if (!password) return res.status(400).json({ error: 'Enter your password to confirm' })
  try {
    const result = await withClient(async (client) => {
      await client.query('BEGIN')
      try {
        const { rows } = await client.query(
          `SELECT id, role, password_hash, is_active FROM users WHERE id = $1`,
          [req.user.sub],
        )
        const user = rows[0]
        if (!user || user.is_active === false) {
          await client.query('ROLLBACK')
          return { status: 404, error: 'Account not found' }
        }
        const matches = await bcrypt.compare(password, user.password_hash)
        if (!matches) {
          await client.query('ROLLBACK')
          return { status: 401, error: 'Password is incorrect' }
        }
        if (user.role === 'admin') {
          const { rows: admins } = await client.query(
            `SELECT COUNT(*)::int AS n FROM users WHERE role = 'admin' AND is_active = TRUE AND id <> $1`,
            [user.id],
          )
          if (!admins[0].n) {
            await client.query('ROLLBACK')
            return { status: 409, error: 'Add another admin before deleting the last admin account' }
          }
        }
        await recordDeletion(client, user.id)
        await forgetDonor(client, user.id)
        await deleteRecords(client, user.id)
        await client.query(`DELETE FROM users WHERE id = $1`, [user.id])
        await client.query('COMMIT')
        return { status: 200 }
      } catch (err) {
        await client.query('ROLLBACK')
        throw err
      }
    })
    if (result.error) return res.status(result.status).json({ error: result.error })
    res.json({ ok: true })
  } catch (err) {
    console.error('account delete failed', err)
    res.status(500).json({ error: 'Could not delete the account' })
  }
})

router.get('/mosque-requests/photos/:photoId', optionalAuthMiddleware, async (req, res) => {
  try {
    const photo = await withClient((client) => fetchPhotoWithStatus(client, req.params.photoId))
    if (!photo) return res.status(404).json({ error: 'Photo not found' })
    if (photo.status !== 'approved' && req.user?.role !== 'admin') {
      return res.status(403).json({ error: 'Forbidden' })
    }
    res.setHeader('Content-Type', photo.content_type || 'image/jpeg')
    res.setHeader('Cache-Control', 'public, max-age=86400')
    res.send(photo.data)
  } catch (err) {
    console.error('mosque request photo failed', err)
    res.status(500).json({ error: err.message || 'Failed to load photo' })
  }
})

export default router
