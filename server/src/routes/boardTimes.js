import { Router } from 'express'
import { withClient } from '../db/pool.js'
import { authMiddleware, requireRole } from '../middleware/auth.js'
import { decideTimes, listTimeReports, reportTimes } from '../services/boardTimes.js'
import { denied } from '../services/mosquePermissions.js'
import { resolveMosqueDbId } from '../services/mosques.js'

const router = Router()
const manager = [authMiddleware, requireRole('admin', 'mosque_manager')]

const handle = (label, fn) => async (req, res) => {
  try {
    const { status = 200, ...body } = await withClient((client) => fn(client, req))
    res.status(status).json(body)
  } catch (err) {
    console.error(`${label} failed`, err)
    res.status(500).json({ error: 'Something went wrong. Please try again.' })
  }
}

router.post('/mosques/:id/board-times', authMiddleware, handle('Board times', async (client, req) => {
  const dbId = await resolveMosqueDbId(client, req.params.id)
  return dbId ? reportTimes(client, req.user, dbId, req.body) : { status: 404, error: 'Mosque not found' }
}))

router.get('/manager/mosques/:id/board-times', ...manager, handle('Board times list', async (client, req) => {
  const dbId = await resolveMosqueDbId(client, req.params.id)
  if (!dbId) return { status: 404, error: 'Mosque not found' }
  const refused = await denied(client, req.user, dbId, 'times')
  return refused ? { status: 403, error: refused } : { reports: await listTimeReports(client, dbId) }
}))

router.get('/admin/board-times', authMiddleware, requireRole('admin'), handle('Board times list', async (client) => ({ reports: await listTimeReports(client) })))

router.put('/manager/board-times/:id', ...manager, handle('Board times decision', async (client, req) => {
  if (typeof req.body?.use !== 'boolean') return { status: 400, error: 'Choose to use these times or not.' }
  return decideTimes(client, req.user, req.params.id, req.body.use)
}))

export default router
