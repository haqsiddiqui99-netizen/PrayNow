import { Router } from 'express'
import { authMiddleware } from '../middleware/auth.js'
import { readMapLink } from '../services/mapLink.js'

const router = Router()

/** The place in a shortened Google Maps link, for the mosque forms. */
router.post('/map-link', authMiddleware, async (req, res) => {
  try {
    const { status = 200, ...body } = await readMapLink(req.body?.link)
    res.status(status).json(body)
  } catch (err) {
    console.error('Map link failed', err)
    res.status(500).json({ error: 'Something went wrong. Please try again.' })
  }
})

export default router
