import { Router } from 'express'
import { withClient } from '../db/pool.js'
import { authMiddleware, requireRole } from '../middleware/auth.js'
import { decidePin, listPins, reportPin } from '../services/mosquePins.js'
import { resolveMosqueDbId } from '../services/mosques.js'

const router = Router()
const owner = [authMiddleware, requireRole('admin')]

const handle = (label, fn) => async (req, res) => {
  try {
    const { status = 200, ...body } = await withClient((client) => fn(client, req))
    res.status(status).json(body)
  } catch (err) {
    console.error(`${label} failed`, err)
    res.status(500).json({ error: 'Something went wrong. Please try again.' })
  }
}

router.post('/mosques/:id/pin', authMiddleware, handle('Pin report', async (client, req) => {
  const dbId = await resolveMosqueDbId(client, req.params.id)
  return dbId ? reportPin(client, req.user, dbId, req.body) : { status: 404, error: 'Mosque not found' }
}))

router.get('/admin/pins', ...owner, handle('Pin list', async (client) => ({ pins: await listPins(client) })))

router.put('/admin/pins/:id', ...owner, handle('Pin decision', async (client, req) => {
  if (typeof req.body?.move !== 'boolean') return { status: 400, error: 'Choose to move or keep the pin.' }
  return decidePin(client, req.params.id, req.body.move)
}))

export default router
