import { Router } from 'express'
import { withClient } from '../db/pool.js'
import { authMiddleware, optionalAuthMiddleware, requireRole } from '../middleware/auth.js'
import {
  FEEDBACK_STATUSES,
  feedbackFromBody,
  insertFeedback,
  listFeedback,
  setFeedbackStatus,
} from '../services/feedback.js'

const router = Router()
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ownerOnly = [authMiddleware, requireRole('admin')]

/** Anyone can write to the PrayNow team, signed in or not. */
router.post('/feedback', optionalAuthMiddleware, async (req, res) => {
  const { error, fields } = feedbackFromBody(req.body)
  if (error) return res.status(400).json({ error })
  try {
    const result = await withClient((client) => insertFeedback(client, req.user?.sub, fields))
    if (result.error) return res.status(result.status).json({ error: result.error })
    res.status(201).json({ ok: true, id: result.id })
  } catch (err) {
    console.error('feedback failed', err)
    res.status(500).json({ error: 'Could not send your message' })
  }
})

router.get('/admin/feedback', ...ownerOnly, async (req, res) => {
  try {
    res.json(await withClient((client) => listFeedback(client, String(req.query.status || 'new'))))
  } catch (err) {
    console.error('feedback list failed', err)
    res.status(500).json({ error: 'Could not load feedback' })
  }
})

router.patch('/admin/feedback/:id', ...ownerOnly, async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Message not found' })
  const status = req.body?.status
  if (!FEEDBACK_STATUSES.includes(status)) return res.status(400).json({ error: 'Unknown status' })
  try {
    const found = await withClient((client) => setFeedbackStatus(client, req.params.id, status))
    if (!found) return res.status(404).json({ error: 'Message not found' })
    res.json({ ok: true })
  } catch (err) {
    console.error('feedback update failed', err)
    res.status(500).json({ error: 'Could not update the message' })
  }
})

export default router
