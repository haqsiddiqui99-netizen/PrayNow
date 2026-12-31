import { Router } from 'express'
import { withClient } from '../db/pool.js'
import { authMiddleware, requireRole } from '../middleware/auth.js'
import { denied } from '../services/mosquePermissions.js'
import { resolveMosqueDbId } from '../services/mosques.js'
import { answersFor, listOldTimes, markTimesChecked, saveTimeAnswer } from '../services/timesCheck.js'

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

/** The mosque, when this person may change its times. */
async function timesMosque(client, req) {
  const dbId = await resolveMosqueDbId(client, req.params.id)
  if (!dbId) return { status: 404, error: 'Mosque not found' }
  const refused = await denied(client, req.user, dbId, 'times')
  return refused ? { status: 403, error: refused } : { dbId }
}

router.get('/manager/mosques/:id/times-check', ...manager, handle('Times answers', async (client, req) => {
  const { dbId, ...no } = await timesMosque(client, req)
  return dbId ? answersFor(client, dbId) : no
}))

router.put('/manager/mosques/:id/times-check', ...manager, handle('Times check', async (client, req) => {
  const { dbId, ...no } = await timesMosque(client, req)
  if (!dbId) return no
  await markTimesChecked(client, dbId, req.user.sub)
  return { timesCheckedAt: new Date().toISOString() }
}))

router.post('/mosques/:id/time-answer', authMiddleware, handle('Time answer', async (client, req) => {
  const dbId = await resolveMosqueDbId(client, req.params.id)
  if (!dbId) return { status: 404, error: 'Mosque not found' }
  return saveTimeAnswer(client, req.user.sub, dbId, req.body)
}))

router.get('/admin/old-times', authMiddleware, requireRole('admin'), handle('Old times', async (client) => ({ mosques: await listOldTimes(client) })))

export default router
