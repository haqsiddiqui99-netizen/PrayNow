import { Router } from 'express'
import { withClient } from '../db/pool.js'
import { authMiddleware, requireRole } from '../middleware/auth.js'
import { denied } from '../services/mosquePermissions.js'
import { listIncomplete, markAsked, markNoJuma } from '../services/mosqueSetup.js'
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
const NOT_FOUND = { status: 404, error: 'Mosque not found' }

router.get('/admin/mosque-setup', ...owner, handle('Mosques to complete', async (client) => ({ mosques: await listIncomplete(client) })))

router.post('/admin/mosque-setup/:id/asked', ...owner, handle('Mosque asked', async (client, req) => {
  const dbId = await resolveMosqueDbId(client, req.params.id)
  if (!dbId) return NOT_FOUND
  await markAsked(client, dbId)
  return { askedAt: new Date().toISOString() }
}))

router.post('/manager/mosques/:id/no-juma', authMiddleware, requireRole('admin', 'mosque_manager'), handle('No Juma', async (client, req) => {
  const dbId = await resolveMosqueDbId(client, req.params.id)
  if (!dbId) return NOT_FOUND
  const refused = await denied(client, req.user, dbId, 'times')
  if (refused) return { status: 403, error: refused }
  await markNoJuma(client, dbId)
  return { ok: true }
}))

export default router
