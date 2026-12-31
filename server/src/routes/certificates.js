import { randomBytes } from 'node:crypto'
import { Router } from 'express'
import { withClient } from '../db/pool.js'
import { authMiddleware, requireRole } from '../middleware/auth.js'
import { certificateLater, certificatePage, giveCertificate, listCertificates, myCertificate, takeBackCertificate } from '../services/certificates.js'
import { denied } from '../services/mosquePermissions.js'
import { resolveMosqueDbId } from '../services/mosques.js'

const router = Router()
const owner = [authMiddleware, requireRole('admin')]
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

const handle = (label, fn) => async (req, res) => {
  try {
    const { status = 200, ...body } = await withClient((client) => fn(client, req))
    res.status(status).json(body)
  } catch (err) {
    console.error(`${label} failed`, err)
    res.status(500).json({ error: 'Something went wrong. Please try again.' })
  }
}

router.get('/manager/mosques/:id/certificate', authMiddleware, requireRole('admin', 'mosque_manager'), handle('My certificate', async (client, req) => {
  const dbId = await resolveMosqueDbId(client, req.params.id)
  if (!dbId) return { status: 404, error: 'Mosque not found' }
  const refused = await denied(client, req.user, dbId)
  return refused ? { status: 403, error: refused } : { certificate: await myCertificate(client, req.user.sub, dbId) }
}))

router.get('/admin/certificates', ...owner, handle('Certificates', (client) => listCertificates(client)))

/** Each answer sends the whole list back. */
const answer = (fn) => async (client, req) => {
  if (!UUID.test(req.params.id)) return { status: 404, error: 'Not found' }
  const result = await fn(client, req)
  return result?.error ? result : listCertificates(client)
}
router.post('/admin/certificates/:id/give', ...owner, handle('Give certificate', answer((client, req) => giveCertificate(client, req.params.id, req.user.sub, req.body))))
router.post('/admin/certificates/:id/later', ...owner, handle('Certificate later', answer(async (client, req) => void (await certificateLater(client, req.params.id)))))
router.delete('/admin/certificates/:id', ...owner, handle('Take back certificate', answer(async (client, req) => void (await takeBackCertificate(client, req.params.id)))))

// Anyone with the link can open it, like a printed one on a wall. The link cannot be guessed.
router.get('/certificates/:token', async (req, res) => {
  try {
    const nonce = randomBytes(16).toString('base64')
    const page = await withClient((client) => certificatePage(client, req.params.token, nonce))
    res.setHeader('Content-Security-Policy', `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`)
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Robots-Tag', 'noindex')
    res.status(page ? 200 : 404).type('html').send(page ?? '<!doctype html><meta charset="utf-8"><title>PrayNow</title><p>This certificate is not here any more.</p>')
  } catch (err) {
    console.error('Certificate page failed', err)
    res.status(500).type('text').send('Something went wrong. Please try again.')
  }
})

export default router
