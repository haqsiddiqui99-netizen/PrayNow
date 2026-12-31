import { Router } from 'express'
import { withClient } from '../db/pool.js'
import { authMiddleware, requireRole } from '../middleware/auth.js'
import { cardsFor, listCards, reviewCard } from '../services/dailyCards.js'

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

router.get('/daily-cards', handle('Daily cards', (client) => cardsFor(client)))
router.get('/admin/daily-cards', ...owner, handle('Daily card list', async (client) => ({ cards: await listCards(client) })))
router.put('/admin/daily-cards/:id', ...owner, handle('Daily card review', (client, req) => reviewCard(client, req.params.id, req.user.sub, req.body)))

export default router
