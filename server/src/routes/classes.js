import { Router } from 'express'
import { withClient } from '../db/pool.js'
import { authMiddleware, requireRole } from '../middleware/auth.js'
import {
  addClass,
  answerRequest,
  askPlace,
  cancelRequest,
  classFromBody,
  classRow,
  confirmClasses,
  listClasses,
  managerClasses,
  myRequests,
  removeClass,
  requestRow,
  setClassFull,
  updateClass,
} from '../services/classes.js'
import { denied } from '../services/mosquePermissions.js'
import { resolveMosqueDbId } from '../services/mosques.js'

const router = Router()
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const manager = [authMiddleware, requireRole('admin', 'mosque_manager')]
const GONE = { status: 404, error: 'This class was removed.' }

const handle = (label, fn) => async (req, res) => {
  try {
    const { status = 200, ...body } = await withClient((client) => fn(client, req))
    res.status(status).json(body)
  } catch (err) {
    console.error(`${label} failed`, err)
    res.status(500).json({ error: 'Something went wrong. Please try again.' })
  }
}

/** Runs `fn` for a person who looks after this mosque's board, then answers with the classes as they are now. */
const atMosque = (label, fn) => handle(label, async (client, req) => {
  const dbId = await resolveMosqueDbId(client, req.params.id)
  if (!dbId) return { status: 404, error: 'Mosque not found' }
  const refused = await denied(client, req.user, dbId, 'board')
  if (refused) return { status: 403, error: refused }
  const done = await fn(client, req, dbId)
  return done?.error ? done : managerClasses(client, dbId)
})
const atClass = (label, fn) => handle(label, async (client, req) => {
  const row = UUID.test(req.params.id) ? await classRow(client, req.params.id) : null
  if (!row) return GONE
  const refused = await denied(client, req.user, row.mosque_id, 'board')
  if (refused) return { status: 403, error: refused }
  const done = await fn(client, req, row)
  return done?.error ? done : managerClasses(client, row.mosque_id)
})

router.get('/classes', handle('Classes', async (client) => ({ classes: await listClasses(client) })))

router.get('/manager/mosques/:id/classes', ...manager, atMosque('Mosque classes', () => null))
router.post('/manager/mosques/:id/classes', ...manager, atMosque('Class add', (client, req, dbId) => {
  const c = classFromBody(req.body)
  return c.error ? { status: 400, error: c.error } : addClass(client, dbId, c, req.user.sub)
}))
router.post('/manager/mosques/:id/classes/running', ...manager, atMosque('Classes confirm', async (client, _req, dbId) => {
  await confirmClasses(client, dbId)
}))

router.put('/manager/classes/:id', ...manager, atClass('Class save', async (client, req, row) => {
  const c = classFromBody(req.body)
  if (c.error) return { status: 400, error: c.error }
  await updateClass(client, row.id, c, req.user.sub)
}))
router.put('/manager/classes/:id/full', ...manager, atClass('Class full', async (client, req, row) => {
  if (typeof req.body?.full !== 'boolean') return { status: 400, error: 'Say if the class is full.' }
  await setClassFull(client, row.id, req.body.full)
}))
router.delete('/manager/classes/:id', ...manager, atClass('Class remove', (client, _req, row) => removeClass(client, row)))

router.put('/manager/class-requests/:id', ...manager, handle('Class answer', async (client, req) => {
  const request = UUID.test(req.params.id) ? await requestRow(client, req.params.id) : null
  if (!request) return { status: 404, error: 'This request was cancelled.' }
  const row = await classRow(client, request.class_id)
  const refused = await denied(client, req.user, row.mosque_id, 'board')
  if (refused) return { status: 403, error: refused }
  if (!['accepted', 'declined'].includes(req.body?.status)) return { status: 400, error: 'Give a place or say the class is full.' }
  await answerRequest(client, request, row, req.body.status)
  return managerClasses(client, row.mosque_id)
}))

router.get('/class-requests', authMiddleware, handle('My class requests', async (client, req) => ({ requests: await myRequests(client, req.user.sub) })))
router.post('/class-requests', authMiddleware, handle('Class request', async (client, req) => {
  const id = String(req.body?.classId ?? '')
  // The same list people see, so a hidden class or a closed mosque takes no requests.
  const shown = UUID.test(id) && (await listClasses(client)).some((c) => c.id === id)
  if (!shown) return GONE
  const asked = await askPlace(client, req.user.sub, await classRow(client, id), req.body)
  return asked.error ? asked : { requests: await myRequests(client, req.user.sub) }
}))
router.delete('/class-requests/:id', authMiddleware, handle('Class request cancel', async (client, req) => {
  if (UUID.test(req.params.id)) await cancelRequest(client, req.user.sub, req.params.id)
  return { requests: await myRequests(client, req.user.sub) }
}))

export default router
