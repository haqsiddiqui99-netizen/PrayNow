import { Router } from 'express'
import { withClient } from '../db/pool.js'
import { authMiddleware, requireRole, signToken } from '../middleware/auth.js'
import { completeReset, dismissReset, issueCode, listResets, requestReset } from '../services/passwordResets.js'

const router = Router()
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ownerOnly = [authMiddleware, requireRole('admin')]

const mobileFrom = (body) => {
  const digits = String(body?.mobile ?? '').replace(/\D/g, '')
  return digits.length >= 10 && digits.length <= 15 ? digits : ''
}

/** Always gives the same answer, whether or not the number has an account. */
router.post('/password-reset/request', (req, res) => {
  const mobile = mobileFrom(req.body)
  if (!mobile) return res.status(400).json({ error: 'Enter a valid 10-digit mobile number' })
  // Answered first, so the time it takes says nothing about the number either.
  res.json({ ok: true })
  withClient((client) => requestReset(client, mobile)).catch((err) => console.error('password reset request failed', err))
})

router.post('/password-reset/complete', async (req, res) => {
  const mobile = mobileFrom(req.body)
  const code = String(req.body?.code ?? '').replace(/\D/g, '')
  // Sign-in trims the password, so save it trimmed too.
  const password = typeof req.body?.password === 'string' ? req.body.password.trim() : ''
  if (!mobile) return res.status(400).json({ error: 'Enter a valid 10-digit mobile number' })
  if (code.length !== 6) return res.status(400).json({ error: 'Enter the 6-digit code' })
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' })
  try {
    const { user, error, status } = await withClient((client) => completeReset(client, { mobile, code, password }))
    if (error) return res.status(status).json({ error })
    res.json({
      token: signToken(user),
      user: { id: user.id, email: user.email, name: user.full_name, mobile: user.mobile || '', role: user.role },
    })
  } catch (err) {
    console.error('password reset failed', err)
    res.status(500).json({ error: 'Could not save the new password' })
  }
})

router.get('/admin/password-resets', ...ownerOnly, async (_req, res) => {
  try {
    res.json(await withClient(listResets))
  } catch (err) {
    console.error('password reset list failed', err)
    res.status(500).json({ error: 'Could not load the requests' })
  }
})

router.post('/admin/password-resets/:userId/code', ...ownerOnly, async (req, res) => {
  try {
    const issued = UUID_RE.test(req.params.userId)
      ? await withClient((client) => issueCode(client, req.params.userId, req.user.sub))
      : null
    if (!issued) return res.status(404).json({ error: 'This request is already closed' })
    res.set('Cache-Control', 'no-store').json(issued)
  } catch (err) {
    console.error('password reset code failed', err)
    res.status(500).json({ error: 'Could not make a code' })
  }
})

router.post('/admin/password-resets/:userId/dismiss', ...ownerOnly, async (req, res) => {
  try {
    const done = UUID_RE.test(req.params.userId) && (await withClient((client) => dismissReset(client, req.params.userId)))
    if (!done) return res.status(404).json({ error: 'This request is already closed' })
    res.json({ ok: true })
  } catch (err) {
    console.error('password reset dismiss failed', err)
    res.status(500).json({ error: 'Could not close the request' })
  }
})

export default router
