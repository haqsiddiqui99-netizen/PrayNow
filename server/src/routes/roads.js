import { Router } from 'express'
import { distancesFrom } from '../services/roads.js'

const router = Router()

/** The place comes in the body, not the address, so it is not written to any log. Nothing about it is stored. */
router.post('/road-distances', async (req, res) => {
  const lat = req.body?.lat
  const lng = req.body?.lng
  if (typeof lat !== 'number' || typeof lng !== 'number' || !(Math.abs(lat) <= 85) || !(Math.abs(lng) <= 179)) {
    return res.status(400).json({ error: 'A place is needed.' })
  }
  try {
    res.json(await distancesFrom(lat, lng))
  } catch (err) {
    console.error('Road distances failed', err instanceof Error ? err.message : err)
    res.status(500).json({ error: 'Something went wrong. Please try again.' })
  }
})

export default router
