import { Router } from 'express'
import { getPool } from '../db/pool.js'
import { authMiddleware, requireRole, signToken } from '../middleware/auth.js'
import { fetchMosqueById, resolveMosqueDbId, userCanManageMosque } from '../services/mosques.js'
import { createInvite, fetchInviteById, hashInviteCode, inviteFromRow, listInvites, mobileKey } from '../services/mosqueInvites.js'
import { applyDetailChange, listDetailChanges } from '../services/mosqueDetailChanges.js'
import { notifyUsers } from '../services/notifications.js'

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

async function ownerIds(client) {
  const { rows } = await client.query(`SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE`)
  return rows.map((r) => r.id)
}

/** Resolves the mosque and checks the caller may manage it; sends the error response itself. */
async function managedMosque(client, req, res) {
  const dbId = await resolveMosqueDbId(client, req.params.id)
  if (!dbId) {
    res.status(404).json({ error: 'Mosque not found' })
    return null
  }
  if (!(await userCanManageMosque(client, req.user.sub, req.user.role, dbId))) {
    res.status(403).json({ error: 'Not assigned to this mosque' })
    return null
  }
  return dbId
}

// --- Invite codes: the owner (or an existing admin of the mosque) invites someone they verified ---

router.get('/admin/invites', authMiddleware, requireRole('admin'), async (_req, res) => {
  try {
    res.json({ invites: await withClient((client) => listInvites(client)) })
  } catch (err) {
    console.error('list invites failed', err)
    res.status(500).json({ error: 'Could not load invites' })
  }
})

router.get('/manager/mosques/:id/invites', authMiddleware, requireRole('admin', 'mosque_manager'), async (req, res) => {
  try {
    await withClient(async (client) => {
      const dbId = await managedMosque(client, req, res)
      if (!dbId) return
      res.json({ invites: await listInvites(client, dbId) })
    })
  } catch (err) {
    console.error('list mosque invites failed', err)
    res.status(500).json({ error: 'Could not load invites' })
  }
})

router.post('/manager/mosques/:id/invites', authMiddleware, requireRole('admin', 'mosque_manager'), async (req, res) => {
  try {
    await withClient(async (client) => {
      const dbId = await managedMosque(client, req, res)
      if (!dbId) return
      const result = await createInvite(client, {
        mosqueDbId: dbId,
        name: req.body?.name,
        mobile: req.body?.mobile,
        createdBy: req.user.sub,
      })
      if (result.error) return res.status(400).json({ error: result.error })
      res.status(201).json(result)
    })
  } catch (err) {
    console.error('create invite failed', err)
    res.status(500).json({ error: 'Could not create the code' })
  }
})

router.delete('/manager/invites/:inviteId', authMiddleware, requireRole('admin', 'mosque_manager'), async (req, res) => {
  try {
    await withClient(async (client) => {
      const row = await fetchInviteById(client, req.params.inviteId)
      if (!row) return res.status(404).json({ error: 'Code not found' })
      if (!(await userCanManageMosque(client, req.user.sub, req.user.role, row.mosque_id))) {
        return res.status(403).json({ error: 'Not assigned to this mosque' })
      }
      if (!row.used_at && !row.revoked_at) {
        await client.query(`UPDATE mosque_invites SET revoked_at = NOW() WHERE id = $1`, [row.id])
      }
      res.json({ invite: inviteFromRow(await fetchInviteById(client, row.id)) })
    })
  } catch (err) {
    console.error('revoke invite failed', err)
    res.status(500).json({ error: 'Could not cancel the code' })
  }
})

// The invited person, signed in with their own account, turns the code into admin access.
router.post('/me/redeem-invite', authMiddleware, async (req, res) => {
  try {
    await withClient(async (client) => {
      const { rows: users } = await client.query(
        `SELECT id, email, full_name, mobile, role, is_active FROM users WHERE id = $1`,
        [req.user.sub],
      )
      const user = users[0]
      if (!user || user.is_active === false) return res.status(401).json({ error: 'Invalid token' })

      const { rows } = await client.query(
        `SELECT id, mosque_id, for_mobile, expires_at, used_at, revoked_at FROM mosque_invites WHERE code_hash = $1`,
        [hashInviteCode(req.body?.code)],
      )
      const invite = rows[0]
      if (!invite || invite.revoked_at) return res.status(400).json({ error: 'That code is not valid. Check it and try again.' })
      if (invite.used_at) return res.status(400).json({ error: 'That code has already been used.' })
      if (new Date(invite.expires_at).getTime() <= Date.now()) {
        return res.status(400).json({ error: 'That code has expired. Ask for a new one.' })
      }
      if (mobileKey(user.mobile) !== mobileKey(invite.for_mobile)) {
        return res.status(403).json({ error: 'This code was made for a different mobile number. Sign in with the number you gave.' })
      }

      await client.query('BEGIN')
      try {
        const { rowCount } = await client.query(
          `UPDATE mosque_invites SET used_at = NOW(), used_by = $2
           WHERE id = $1 AND used_at IS NULL AND revoked_at IS NULL`,
          [invite.id, user.id],
        )
        if (!rowCount) throw Object.assign(new Error('That code has already been used.'), { status: 400 })
        await client.query(
          `INSERT INTO mosque_assignments (user_id, mosque_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [user.id, invite.mosque_id],
        )
        // The owner keeps owner rights; everyone else becomes a mosque admin.
        if (user.role === 'app_user') {
          await client.query(`UPDATE users SET role = 'mosque_manager', updated_at = NOW() WHERE id = $1`, [user.id])
          user.role = 'mosque_manager'
        }
        await client.query('COMMIT')
      } catch (err) {
        await client.query('ROLLBACK')
        if (err.status) return res.status(err.status).json({ error: err.message })
        throw err
      }

      const mosque = await fetchMosqueById(client, invite.mosque_id)
      try {
        await notifyUsers(client, await ownerIds(client), invite.mosque_id, {
          type: 'announcement',
          title: `New admin for ${mosque?.name || 'a mosque'}`.slice(0, 255),
          body: `${user.full_name} (${user.mobile || 'no mobile'}) used an invite code.`.slice(0, 500),
        })
      } catch (err) {
        console.warn('[notify] new admin alert failed', err instanceof Error ? err.message : err)
      }

      // The role lives in the token, so hand back a fresh one or the app would not see the change.
      res.json({
        token: signToken(user),
        user: { id: user.id, email: user.email, name: user.full_name, mobile: user.mobile || '', role: user.role },
        mosque: mosque ? { id: mosque.id, name: mosque.name } : null,
      })
    })
  } catch (err) {
    console.error('redeem invite failed', err)
    res.status(500).json({ error: 'Could not use the code' })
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
