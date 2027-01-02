import { Router } from 'express'
import { withClient } from '../db/pool.js'
import { authMiddleware, optionalAuthMiddleware, requireRole } from '../middleware/auth.js'
import {
  answerAudio,
  answerQuestion,
  askAt,
  askImam,
  declineQuestion,
  deleteQuestion,
  imamPage,
  isImam,
  myQuestions,
  questionById,
  saveAskSettings,
  sharedQuestion,
} from '../services/imamQuestions.js'
import { resolveMosqueDbId } from '../services/mosques.js'

const router = Router()
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const manager = [authMiddleware, requireRole('admin', 'mosque_manager')]
const NOT_IMAM = { status: 403, error: 'Only the imam of this mosque can open this.' }
const NO_MOSQUE = { status: 404, error: 'Mosque not found' }

const handle = (label, fn) => async (req, res) => {
  try {
    const { status = 200, ...body } = await withClient((client) => fn(client, req))
    res.status(status).json(body)
  } catch (err) {
    // The message only: a question must not end up in the server's log.
    console.error(`${label} failed`, err instanceof Error ? err.message : 'error')
    res.status(500).json({ error: 'Something went wrong. Please try again.' })
  }
}

router.get('/ask-imam/:id', handle('Ask the imam', async (client, req) => {
  const dbId = await resolveMosqueDbId(client, req.params.id)
  return dbId ? askAt(client, dbId) : NO_MOSQUE
}))

router.get('/imam-answers/:key', optionalAuthMiddleware, async (req, res) => {
  if (!UUID.test(req.params.key)) return res.status(404).end()
  try {
    const row = await withClient((client) => answerAudio(client, req.params.key, req.user?.sub))
    if (!row?.audio) return res.status(404).end()
    res.setHeader('Content-Type', row.audio_mime || 'audio/mp4')
    res.setHeader('Cache-Control', 'private, no-store')
    res.send(Buffer.from(row.audio, 'base64'))
  } catch (err) {
    console.error('Imam answer audio failed', err instanceof Error ? err.message : 'error')
    res.status(500).end()
  }
})

// --- The person who asks ---

const mine = async (client, req) => ({ questions: await myQuestions(client, req.user.sub) })

router.get('/me/questions', authMiddleware, handle('My questions', mine))

router.post('/me/questions', authMiddleware, handle('Question', async (client, req) => {
  const dbId = await resolveMosqueDbId(client, String(req.body?.mosqueId ?? ''))
  if (!dbId) return NO_MOSQUE
  const asked = await askImam(client, req.user.sub, dbId, req.body)
  return asked.error ? asked : mine(client, req)
}))

router.delete('/me/questions/:id', authMiddleware, handle('Question delete', async (client, req) => {
  if (UUID.test(req.params.id)) await deleteQuestion(client, req.user.sub, req.params.id)
  return mine(client, req)
}))

// --- The imam ---

router.get('/manager/mosques/:id/questions', ...manager, handle('Imam page', async (client, req) => {
  const dbId = await resolveMosqueDbId(client, req.params.id)
  if (!dbId) return NO_MOSQUE
  return (await isImam(client, dbId, req.user.sub)) ? imamPage(client, dbId) : NOT_IMAM
}))

router.put('/manager/mosques/:id/questions', ...manager, handle('Imam settings', async (client, req) => {
  const dbId = await resolveMosqueDbId(client, req.params.id)
  if (!dbId) return NO_MOSQUE
  if (!(await isImam(client, dbId, req.user.sub))) return NOT_IMAM
  const saved = await saveAskSettings(client, dbId, req.body, req.user.sub)
  return saved.error ? saved : imamPage(client, dbId)
}))

router.put('/manager/questions/:id', ...manager, handle('Imam answer', async (client, req) => {
  const question = UUID.test(req.params.id) ? await questionById(client, req.params.id) : null
  if (!question) return { status: 404, error: 'This question was deleted.' }
  if (!(await isImam(client, question.mosque_id, req.user.sub))) return NOT_IMAM
  const work = { answer: () => answerQuestion(client, question, req.body, req.user.sub), share: () => sharedQuestion(client, question, req.body), decline: () => declineQuestion(client, question) }
  const done = Object.hasOwn(work, req.body?.action) ? await work[req.body.action]() : { status: 400, error: 'Answer or decline the question.' }
  return done.error ? done : imamPage(client, question.mosque_id)
}))

export default router
