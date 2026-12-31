import { Router } from 'express'
import { withClient } from '../db/pool.js'
import { authMiddleware, requireRole } from '../middleware/auth.js'
import { denied } from '../services/mosquePermissions.js'
import { resolveMosqueDbId } from '../services/mosques.js'
import {
  acceptOffer,
  answerNikah,
  askNikah,
  cancelNikah,
  listNikah,
  managerNikah,
  myNikah,
  nikahRequest,
  saveSettings,
  settingsFromBody,
} from '../services/nikah.js'

const router = Router()
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const manager = [authMiddleware, requireRole('admin', 'mosque_manager')]
const GONE = { status: 404, error: 'This request was cancelled.' }

const handle = (label, fn) => async (req, res) => {
  try {
    const { status = 200, ...body } = await withClient((client) => fn(client, req))
    res.status(status).json(body)
  } catch (err) {
    console.error(`${label} failed`, err)
    res.status(500).json({ error: 'Something went wrong. Please try again.' })
  }
}

/** The mosque, when this person looks after its board. */
async function boardMosque(client, req) {
  const dbId = await resolveMosqueDbId(client, req.params.id)
  if (!dbId) return { status: 404, error: 'Mosque not found' }
  const refused = await denied(client, req.user, dbId, 'board')
  return refused ? { status: 403, error: refused } : { dbId }
}

router.get('/nikah', handle('Nikah mosques', async (client) => ({ mosques: await listNikah(client) })))

router.get('/manager/mosques/:id/nikah', ...manager, handle('Mosque nikah', async (client, req) => {
  const { dbId, ...no } = await boardMosque(client, req)
  return dbId ? managerNikah(client, dbId) : no
}))
router.put('/manager/mosques/:id/nikah', ...manager, handle('Nikah settings', async (client, req) => {
  const settings = settingsFromBody(req.body)
  if (settings.error) return { status: 400, error: settings.error }
  const { dbId, ...no } = await boardMosque(client, req)
  if (!dbId) return no
  await saveSettings(client, dbId, settings, req.user.sub)
  return managerNikah(client, dbId)
}))
router.put('/manager/nikah-requests/:id', ...manager, handle('Nikah answer', async (client, req) => {
  const request = UUID.test(req.params.id) ? await nikahRequest(client, req.params.id) : null
  if (!request) return GONE
  const refused = await denied(client, req.user, request.mosque_id, 'board')
  if (refused) return { status: 403, error: refused }
  const done = await answerNikah(client, request, req.body)
  return done.error ? done : managerNikah(client, request.mosque_id)
}))

router.get('/nikah-requests', authMiddleware, handle('My nikah', async (client, req) => ({ requests: await myNikah(client, req.user.sub) })))
router.post('/nikah-requests', authMiddleware, handle('Nikah request', async (client, req) => {
  const dbId = await resolveMosqueDbId(client, String(req.body?.mosqueId ?? ''))
  if (!dbId) return { status: 404, error: 'Mosque not found' }
  const asked = await askNikah(client, req.user.sub, dbId, req.body)
  return asked.error ? asked : { requests: await myNikah(client, req.user.sub) }
}))
router.post('/nikah-requests/:id/accept', authMiddleware, handle('Nikah accept', async (client, req) => {
  const request = UUID.test(req.params.id) ? await nikahRequest(client, req.params.id) : null
  if (!request || String(request.user_id) !== String(req.user.sub)) return GONE
  const done = await acceptOffer(client, request)
  return done.error ? done : { requests: await myNikah(client, req.user.sub) }
}))
router.delete('/nikah-requests/:id', authMiddleware, handle('Nikah cancel', async (client, req) => {
  if (UUID.test(req.params.id)) await cancelNikah(client, req.user.sub, req.params.id)
  return { requests: await myNikah(client, req.user.sub) }
}))

export default router
