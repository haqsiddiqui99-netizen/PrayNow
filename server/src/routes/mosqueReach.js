import { Router } from 'express'
import { withClient } from '../db/pool.js'
import { authMiddleware, requireRole } from '../middleware/auth.js'
import { denied } from '../services/mosquePermissions.js'
import { reachNotesOn, setReachNotes, thankForAzan, weekAt } from '../services/mosqueReach.js'
import { resolveMosqueDbId } from '../services/mosques.js'

const router = Router()
const manager = [authMiddleware, requireRole('admin', 'mosque_manager')]
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

const handle = (label, fn) => async (req, res) => {
  try {
    const { status = 200, ...body } = await withClient((client) => fn(client, req))
    res.status(status).json(body)
  } catch (err) {
    console.error(`${label} failed`, err)
    res.status(500).json({ error: 'Something went wrong. Please try again.' })
  }
}

/** Any admin of the mosque. */
const forMosque = (fn) => async (client, req) => {
  const dbId = await resolveMosqueDbId(client, req.params.id)
  if (!dbId) return { status: 404, error: 'Mosque not found' }
  const refused = await denied(client, req.user, dbId)
  return refused ? { status: 403, error: refused } : fn(client, req, dbId)
}

router.post('/azan/thanks', handle('Azan thanks', async (client, req) => {
  const id = String(req.body?.listenId ?? '')
  const saved = UUID.test(id) && (await thankForAzan(client, id))
  return saved ? { ok: true } : { status: 404, error: 'This azan is over.' }
}))

router.get('/manager/mosques/:id/week', ...manager, handle('Mosque week', forMosque(async (client, req, dbId) => ({
  ...(await weekAt(client, [dbId])),
  notes: await reachNotesOn(client, req.user.sub, dbId),
}))))

router.put('/manager/mosques/:id/week-notes', ...manager, handle('Week notes', forMosque(async (client, req, dbId) => {
  if (typeof req.body?.on !== 'boolean') return { status: 400, error: 'Choose on or off.' }
  await setReachNotes(client, req.user.sub, dbId, req.body.on)
  return { notes: await reachNotesOn(client, req.user.sub, dbId) }
})))

export default router
