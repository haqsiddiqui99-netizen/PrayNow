import { Router } from 'express'
import { withClient } from '../db/pool.js'
import { authMiddleware, requireRole } from '../middleware/auth.js'
import { listProblems, saveProblem, setProblemFixed } from '../services/appProblems.js'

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

/** Sent without an account: a page can break before anyone signs in, and the report should not say who it was. */
router.post('/app-problems', handle('Problem report', (client, req) => saveProblem(client, req.body)))

router.get('/admin/app-problems', ...owner, handle('Problem list', async (client, req) => ({ problems: await listProblems(client, req.query.fixed === 'true') })))

router.put('/admin/app-problems/:id', ...owner, handle('Problem update', async (client, req) => {
  if (typeof req.body?.fixed !== 'boolean') return { status: 400, error: 'Say if it is fixed.' }
  return setProblemFixed(client, req.params.id, req.body.fixed)
}))

export default router
