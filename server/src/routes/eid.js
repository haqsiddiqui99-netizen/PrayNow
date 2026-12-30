import { Router } from 'express'
import { withClient } from '../db/pool.js'
import { authMiddleware, requireRole } from '../middleware/auth.js'
import { eidFieldsFromBody, eidNow, saveEidDate, saveEidTimes } from '../services/eid.js'
import { DAYS_AHEAD, daysBetween, moonDates, saveMoonDate } from '../services/moonDates.js'
import { denied } from '../services/mosquePermissions.js'
import { resolveMosqueDbId } from '../services/mosques.js'

const router = Router()
const NOT_OPEN = 'Eid times are open from 10 days before Eid until Eid day.'

const handle = (label, fn) => async (req, res) => {
  try {
    const { status = 200, ...body } = await withClient((client) => fn(client, req))
    res.status(status).json(body)
  } catch (err) {
    console.error(`${label} failed`, err)
    res.status(500).json({ error: 'Something went wrong. Please try again.' })
  }
}

router.get('/eid', handle('Eid', (client) => eidNow(client)))

router.put(
  '/manager/mosques/:id/eid',
  authMiddleware,
  requireRole('admin', 'mosque_manager'),
  handle('Eid times save', async (client, req) => {
    const fields = eidFieldsFromBody(req.body)
    if (fields.error) return { status: 400, error: fields.error }
    const dbId = await resolveMosqueDbId(client, req.params.id)
    if (!dbId) return { status: 404, error: 'Mosque not found' }
    const refused = await denied(client, req.user, dbId, 'times')
    if (refused) return { status: 403, error: refused }
    const { eid } = await moonDates(client)
    // The key says which Eid the form was filled in for.
    if (!eid || eid.key !== req.body?.key) return { status: 409, error: NOT_OPEN }
    const { rows } = await client.query(`SELECT name FROM mosques WHERE id = $1`, [dbId])
    const notified = await saveEidTimes(client, { dbId, name: rows[0].name }, eid, fields, req.user.sub)
    return { ...(await eidNow(client)), notified }
  }),
)

/** The owner confirms the first day of Ramadan or the day of Eid. The key says which. */
router.put(
  '/admin/eid/date',
  authMiddleware,
  requireRole('admin'),
  handle('Eid date save', async (client, req) => {
    const { eid, ramadan, today } = await moonDates(client)
    const isRamadan = Boolean(ramadan) && ramadan.key === req.body?.key && daysBetween(today, ramadan.date) <= DAYS_AHEAD
    const moon = isRamadan ? ramadan : eid?.key === req.body?.key ? eid : null
    if (!moon) return { status: 409, error: 'You can confirm a date from 10 days before.' }
    const day = String(req.body?.date ?? '')
    if (!moon.days.includes(day)) return { status: 400, error: 'Pick one of the days shown. Ramadan has 29 or 30 days.' }
    let notified = 0
    if (isRamadan) await saveMoonDate(client, moon.key, day, req.user.sub)
    else notified = await saveEidDate(client, moon, day, req.user.sub)
    return { ...(await eidNow(client)), notified }
  }),
)

export default router
