import { Router } from 'express'
import { getPool } from '../db/pool.js'
import { authMiddleware, requireRole } from '../middleware/auth.js'
import { usageReport } from '../services/azanUsage.js'
import { PLANS, listUsers, touchUser, userDetail, userSummary } from '../services/appUsers.js'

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

router.get('/admin/azan-usage', authMiddleware, requireRole('admin'), async (req, res) => {
  try {
    const days = Math.min(365, Math.max(1, Number(req.query.days) || 30))
    res.json(await withClient((client) => usageReport(client, days)))
  } catch (err) {
    console.error('azan usage failed', err)
    res.status(500).json({ error: err.message || 'Failed to load azan usage' })
  }
})

/** Called by the app when it opens, so the owner can see who is active and on what device. */
router.post('/me/ping', authMiddleware, async (req, res) => {
  try {
    await touchUser(pool, req.user.sub, {
      platform: String(req.body?.platform || ''),
      appVersion: String(req.body?.appVersion || ''),
      force: true,
    })
    res.json({ ok: true })
  } catch (err) {
    console.error('ping failed', err)
    res.status(500).json({ error: 'Could not record activity' })
  }
})

router.get('/admin/app-users/summary', authMiddleware, requireRole('admin'), async (_req, res) => {
  try {
    res.json(await withClient((client) => userSummary(client)))
  } catch (err) {
    console.error('user summary failed', err)
    res.status(500).json({ error: err.message || 'Failed to load user numbers' })
  }
})

router.get('/admin/app-users', authMiddleware, requireRole('admin'), async (req, res) => {
  try {
    res.json(await withClient((client) => listUsers(client, req.query || {})))
  } catch (err) {
    console.error('user list failed', err)
    res.status(500).json({ error: err.message || 'Failed to load users' })
  }
})

router.get('/admin/app-users/:id', authMiddleware, requireRole('admin'), async (req, res) => {
  try {
    const user = await withClient((client) => userDetail(client, req.params.id))
    if (!user) return res.status(404).json({ error: 'User not found' })
    res.json(user)
  } catch (err) {
    console.error('user detail failed', err)
    res.status(500).json({ error: err.message || 'Failed to load the user' })
  }
})

/** Owner-only changes: block or restore an account, set the plan, keep a private note. */
router.patch('/admin/app-users/:id', authMiddleware, requireRole('admin'), async (req, res) => {
  const { isActive, plan, planExpiresAt, adminNote } = req.body || {}
  if (plan !== undefined && !PLANS.includes(plan)) return res.status(400).json({ error: 'Unknown plan' })
  let expires = null
  if (planExpiresAt) {
    expires = new Date(planExpiresAt)
    if (Number.isNaN(expires.getTime())) return res.status(400).json({ error: 'Plan end date is not valid' })
  }
  try {
    const result = await withClient(async (client) => {
      const { rows } = await client.query(`SELECT id, role FROM users WHERE id = $1`, [req.params.id])
      const user = rows[0]
      if (!user) return { status: 404, error: 'User not found' }
      if (isActive === false) {
        if (user.id === req.user.sub) return { status: 400, error: 'You cannot deactivate your own account' }
        if (user.role === 'admin') {
          const { rows: others } = await client.query(
            `SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE AND id <> $1`,
            [user.id],
          )
          if (!others.length) return { status: 400, error: 'Keep at least one active app owner' }
        }
      }
      if (typeof isActive === 'boolean') {
        await client.query(`UPDATE users SET is_active = $2, updated_at = NOW() WHERE id = $1`, [user.id, isActive])
      }
      if (plan !== undefined) {
        await client.query(
          `UPDATE users SET plan = $2, plan_expires_at = $3, updated_at = NOW() WHERE id = $1`,
          [user.id, plan, plan === 'free' ? null : expires],
        )
      }
      if (typeof adminNote === 'string') {
        await client.query(`UPDATE users SET admin_note = $2, updated_at = NOW() WHERE id = $1`, [user.id, adminNote.slice(0, 1000)])
      }
      return { status: 200 }
    })
    if (result.error) return res.status(result.status).json({ error: result.error })
    res.json({ ok: true })
  } catch (err) {
    console.error('user update failed', err)
    res.status(500).json({ error: err.message || 'Failed to update the user' })
  }
})

export default router
