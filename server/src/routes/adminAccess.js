import { Router } from 'express'
import { getPool } from '../db/pool.js'
import { authMiddleware, requireRole, signToken } from '../middleware/auth.js'
import { resolveMosqueDbId } from '../services/mosques.js'
import { createRequest, latestRequestFor, listRequests, reviewRequest } from '../services/adminRequests.js'
import { applyDetailChange, listDetailChanges } from '../services/mosqueDetailChanges.js'

const router = Router()
const pool = getPool()

async function withClient(fn) {
  const client = await pool.connect()
  try {
    await client.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    return await fn(client)
  } finally {
    client.release()
  }
}

async function currentUser(client, userId) {
  const { rows } = await client.query(
    `SELECT id, email, full_name, mobile, role, is_active FROM users WHERE id = $1`,
    [userId],
  )
  const user = rows[0]
  return user && user.is_active !== false ? user : null
}

function publicUser(user) {
  return { id: user.id, email: user.email, name: user.full_name, mobile: user.mobile || '', role: user.role }
}

// --- "I manage a mosque": the user asks, the owner verifies and approves ---

/**
 * The caller's latest request. The role lives in the token, so once the owner has approved,
 * a fresh token comes back too and the app switches to the admin view.
 */
router.get('/me/admin-request', authMiddleware, async (req, res) => {
  try {
    await withClient(async (client) => {
      const user = await currentUser(client, req.user.sub)
      if (!user) return res.status(401).json({ error: 'Invalid token' })
      const request = await latestRequestFor(client, user.id)
      const session = user.role !== req.user.role ? { token: signToken(user), user: publicUser(user) } : {}
      res.json({ request, ...session })
    })
  } catch (err) {
    console.error('load admin request failed', err)
    res.status(500).json({ error: 'Could not load your request' })
  }
})

router.post('/me/admin-request', authMiddleware, async (req, res) => {
  try {
    await withClient(async (client) => {
      const user = await currentUser(client, req.user.sub)
      if (!user) return res.status(401).json({ error: 'Invalid token' })
      if (user.role === 'admin') return res.status(400).json({ error: 'The app owner already manages every mosque.' })
      const mosqueDbId = await resolveMosqueDbId(client, String(req.body?.mosqueId || ''))
      if (!mosqueDbId) return res.status(404).json({ error: 'Pick a mosque from the list.' })
      const result = await createRequest(client, {
        user,
        mosqueDbId,
        roleAtMosque: req.body?.roleAtMosque,
        note: req.body?.note,
        contactName: req.body?.contactName,
        contactMobile: req.body?.contactMobile,
      })
      if (result.error) return res.status(result.status || 400).json({ error: result.error })
      res.status(201).json(result)
    })
  } catch (err) {
    console.error('create admin request failed', err)
    res.status(500).json({ error: 'Could not send the request' })
  }
})

router.get('/admin/admin-requests', authMiddleware, requireRole('admin'), async (req, res) => {
  try {
    const status = ['pending', 'approved', 'rejected', 'all'].includes(req.query.status) ? req.query.status : 'pending'
    res.json({ requests: await withClient((client) => listRequests(client, status)) })
  } catch (err) {
    console.error('list admin requests failed', err)
    res.status(500).json({ error: 'Could not load requests' })
  }
})

router.post('/admin/admin-requests/:requestId/:decision', authMiddleware, requireRole('admin'), async (req, res) => {
  const { decision } = req.params
  if (!['approve', 'reject'].includes(decision)) return res.status(404).json({ error: 'Not found' })
  try {
    await withClient(async (client) => {
      const result = await reviewRequest(client, req.params.requestId, decision === 'approve', req.user.sub, req.body?.reviewNote)
      if (result.error) return res.status(result.status || 400).json({ error: result.error })
      res.json(result)
    })
  } catch (err) {
    console.error('review admin request failed', err)
    res.status(500).json({ error: 'Could not save the decision' })
  }
})

// Owner removes someone's admin access to one mosque.
router.delete('/admin/mosques/:id/assign/:userId', authMiddleware, requireRole('admin'), async (req, res) => {
  try {
    await withClient(async (client) => {
      const dbId = await resolveMosqueDbId(client, req.params.id)
      if (!dbId) return res.status(404).json({ error: 'Mosque not found' })
      await client.query(`DELETE FROM mosque_assignments WHERE user_id = $1 AND mosque_id = $2`, [req.params.userId, dbId])
      const { rows } = await client.query(`SELECT 1 FROM mosque_assignments WHERE user_id = $1 LIMIT 1`, [req.params.userId])
      // Someone left with no mosque goes back to being an everyday user.
      if (!rows.length) {
        await client.query(
          `UPDATE users SET role = 'app_user', updated_at = NOW() WHERE id = $1 AND role = 'mosque_manager'`,
          [req.params.userId],
        )
      }
      res.json({ ok: true })
    })
  } catch (err) {
    console.error('unassign failed', err)
    res.status(500).json({ error: 'Could not remove the admin' })
  }
})

// --- Name, address, phone and location edits from mosque admins wait for the owner ---

router.get('/admin/detail-changes', authMiddleware, requireRole('admin'), async (req, res) => {
  try {
    const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending'
    res.json({ changes: await withClient((client) => listDetailChanges(client, status)) })
  } catch (err) {
    console.error('list detail changes failed', err)
    res.status(500).json({ error: 'Could not load changes' })
  }
})

router.post('/admin/detail-changes/:changeId/:decision', authMiddleware, requireRole('admin'), async (req, res) => {
  const { decision } = req.params
  if (!['approve', 'reject'].includes(decision)) return res.status(404).json({ error: 'Not found' })
  try {
    await withClient(async (client) => {
      const result = await applyDetailChange(client, req.params.changeId, decision === 'approve', req.user.sub)
      if (result.error) return res.status(result.status || 400).json({ error: result.error })
      res.json(result)
    })
  } catch (err) {
    console.error('review detail change failed', err)
    res.status(500).json({ error: 'Could not save the decision' })
  }
})

export default router
