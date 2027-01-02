import { Router } from 'express'
import { withClient } from '../db/pool.js'
import { authMiddleware, requireRole } from '../middleware/auth.js'
import { eidNow } from '../services/eid.js'
import { answerOffer, cancelOffer, iftarOffer, myOffers, offerIftar, setIftarDay } from '../services/iftarOffers.js'
import { moonDates } from '../services/moonDates.js'
import { denied } from '../services/mosquePermissions.js'
import { resolveMosqueDbId } from '../services/mosques.js'
import {
  answerItikaf,
  askItikaf,
  boardFromBody,
  cancelItikaf,
  itikafRequest,
  managerBoard,
  myItikaf,
  saveBoard,
} from '../services/ramadanBoard.js'

const router = Router()
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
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

/** The mosque, when this person looks after its board. */
async function boardMosque(client, req) {
  const dbId = await resolveMosqueDbId(client, req.params.id)
  if (!dbId) return { status: 404, error: 'Mosque not found' }
  const refused = await denied(client, req.user, dbId, 'board')
  return refused ? { status: 403, error: refused } : { dbId }
}

router.get('/manager/mosques/:id/ramadan', ...manager, handle('Ramadan board', async (client, req) => {
  const { dbId, ...no } = await boardMosque(client, req)
  return dbId ? managerBoard(client, dbId) : no
}))

router.put('/manager/mosques/:id/ramadan', ...manager, handle('Ramadan board save', async (client, req) => {
  const board = boardFromBody(req.body)
  if (board.error) return { status: 400, error: board.error }
  const { dbId, ...no } = await boardMosque(client, req)
  if (!dbId) return no
  const { ramadan } = await moonDates(client)
  // The key says which Ramadan the form was filled in for.
  if (!ramadan || ramadan.key !== req.body.key) return { status: 409, error: 'That Ramadan is over. Open this page again.' }
  const saved = await saveBoard(client, dbId, ramadan.key, board, req.user.sub)
  if (saved.error) return saved
  return { ...(await managerBoard(client, dbId)), now: await eidNow(client) }
}))

router.put('/manager/itikaf/:id', ...manager, handle('Itikaf answer', async (client, req) => {
  const request = UUID.test(req.params.id) ? await itikafRequest(client, req.params.id) : null
  if (!request) return { status: 404, error: 'This request was cancelled.' }
  const refused = await denied(client, req.user, request.mosque_id, 'board')
  if (refused) return { status: 403, error: refused }
  if (!['accepted', 'declined'].includes(req.body?.status)) return { status: 400, error: 'Accept or decline the request.' }
  const done = await answerItikaf(client, request, req.body.status)
  if (done.error) return done
  return { ...(await managerBoard(client, request.mosque_id)), now: await eidNow(client) }
}))

router.put('/manager/mosques/:id/iftar-days', ...manager, handle('Iftar day', async (client, req) => {
  const { dbId, ...no } = await boardMosque(client, req)
  if (!dbId) return no
  const { ramadan } = await moonDates(client)
  if (!ramadan || ramadan.key !== req.body?.key) return { status: 409, error: 'That Ramadan is over. Open this page again.' }
  const done = await setIftarDay(client, dbId, ramadan, req.body.day, req.body.taken === true)
  if (done.error) return done
  return { ...(await managerBoard(client, dbId)), now: await eidNow(client) }
}))

router.put('/manager/iftar/:id', ...manager, handle('Iftar answer', async (client, req) => {
  const offer = UUID.test(req.params.id) ? await iftarOffer(client, req.params.id) : null
  if (!offer) return { status: 404, error: 'This offer was cancelled.' }
  const refused = await denied(client, req.user, offer.mosque_id, 'board')
  if (refused) return { status: 403, error: refused }
  if (!['accepted', 'declined'].includes(req.body?.status)) return { status: 400, error: 'Accept or decline the offer.' }
  const done = await answerOffer(client, offer, req.body.status)
  if (done.error) return done
  return { ...(await managerBoard(client, offer.mosque_id)), now: await eidNow(client) }
}))

router.get('/iftar', authMiddleware, handle('My iftar offers', async (client, req) => ({ offers: await myOffers(client, req.user.sub) })))

router.post('/iftar', authMiddleware, handle('Iftar offer', async (client, req) => {
  const dbId = await resolveMosqueDbId(client, String(req.body?.mosqueId ?? ''))
  if (!dbId) return { status: 404, error: 'Mosque not found' }
  const offered = await offerIftar(client, req.user.sub, dbId, req.body)
  return offered.error ? offered : { offers: await myOffers(client, req.user.sub) }
}))

router.delete('/iftar/:id', authMiddleware, handle('Iftar cancel', async (client, req) => {
  if (UUID.test(req.params.id)) await cancelOffer(client, req.user.sub, req.params.id)
  return { offers: await myOffers(client, req.user.sub) }
}))

router.get('/itikaf', authMiddleware, handle('My itikaf', async (client, req) => ({ requests: await myItikaf(client, req.user.sub) })))

router.post('/itikaf', authMiddleware, handle('Itikaf request', async (client, req) => {
  const dbId = await resolveMosqueDbId(client, String(req.body?.mosqueId ?? ''))
  if (!dbId) return { status: 404, error: 'Mosque not found' }
  const asked = await askItikaf(client, req.user.sub, dbId, req.body)
  return asked.error ? asked : { requests: await myItikaf(client, req.user.sub) }
}))

router.delete('/itikaf/:id', authMiddleware, handle('Itikaf cancel', async (client, req) => {
  if (UUID.test(req.params.id)) await cancelItikaf(client, req.user.sub, req.params.id)
  return { requests: await myItikaf(client, req.user.sub) }
}))

export default router
