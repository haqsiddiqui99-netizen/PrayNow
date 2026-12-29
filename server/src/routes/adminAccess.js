import { Router } from 'express'
import { getPool } from '../db/pool.js'
import { authMiddleware, requireRole, signToken } from '../middleware/auth.js'
import { resolveMosqueDbId } from '../services/mosques.js'
import { createMosqueAdmins } from '../services/mosqueAdmins.js'
import { accessAt } from '../services/mosquePermissions.js'
import { addMember, askDonations, listTeam, removeMember, setAccess, updateMember } from '../services/mosqueTeam.js'
import { createRequest, latestRequestFor, listRequests, reviewRequest } from '../services/adminRequests.js'
import { applyDetailChange, listDetailChanges } from '../services/mosqueDetailChanges.js'
import { changesFor, createChange, listChanges, reviewChange, tell, unassignMosque } from '../services/adminChanges.js'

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

// Owner creates one or more admins, each with a role, for the same mosques.
router.post('/admin/mosque-admins', authMiddleware, requireRole('admin'), async (req, res) => {
  try {
    await withClient(async (client) => {
      const { error, status, index, field, admins } = await createMosqueAdmins(client, req.body || {})
      if (error) return res.status(status).json({ error, index, field })
      res.status(201).json({ admins })
    })
  } catch (err) {
    console.error('create mosque admins failed', err)
    res.status(500).json({ error: 'Could not create the admins' })
  }
})

// --- The mosque's team, managed by its main admin (or the app owner) ---

const forTeam = (label, fn) => async (req, res) => {
  try {
    await withClient(async (client) => {
      const dbId = await resolveMosqueDbId(client, req.params.id)
      if (!dbId) return res.status(404).json({ error: 'Mosque not found' })
      const access = await accessAt(client, req.user, dbId)
      if (!access?.owner && !access?.isMain) return res.status(403).json({ error: 'Only the main admin can manage the team' })
      const { rows } = await client.query('SELECT full_name FROM users WHERE id = $1', [req.user.sub])
      const { error, status, field, ...result } = await fn(client, dbId, { id: req.user.sub, name: rows[0]?.full_name || 'The main admin' }, req)
      if (error) return res.status(status).json({ error, field })
      res.json(result)
    })
  } catch (err) {
    console.error(`${label} failed`, err)
    res.status(500).json({ error: 'Something went wrong. Please try again.' })
  }
}
const manager = [authMiddleware, requireRole('admin', 'mosque_manager')]
const team = '/manager/mosques/:id/team'

router.get(team, manager, forTeam('Team list', (client, dbId) => listTeam(client, dbId)))
router.post(team, manager, forTeam('Team add', (client, dbId, actor, req) => addMember(client, dbId, actor, req.body)))
router.patch(`${team}/:userId`, manager, forTeam('Team change', (client, dbId, actor, req) => updateMember(client, dbId, actor, req.params.userId, req.body)))
router.delete(`${team}/:userId`, manager, forTeam('Team remove', (client, dbId, actor, req) => removeMember(client, dbId, actor, req.params.userId)))
router.post(`${team}/:userId/ask-donations`, manager, forTeam('Donations request', (client, dbId, actor, req) => askDonations(client, dbId, actor, req.params.userId)))

// Owner changes an admin's role, what they can do, or who the main admin is.
router.patch('/admin/mosques/:id/assign/:userId', authMiddleware, requireRole('admin'), async (req, res) => {
  try {
    await withClient(async (client) => {
      const dbId = await resolveMosqueDbId(client, req.params.id)
      if (!dbId) return res.status(404).json({ error: 'Mosque not found' })
      const { error, status, ...result } = await setAccess(client, dbId, req.params.userId, req.body)
      if (error) return res.status(status).json({ error })
      res.json(result)
    })
  } catch (err) {
    console.error('set admin role failed', err)
    res.status(500).json({ error: 'Could not save the role' })
  }
})

// Owner removes someone's admin access to one mosque.
router.delete('/admin/mosques/:id/assign/:userId', authMiddleware, requireRole('admin'), async (req, res) => {
  try {
    await withClient(async (client) => {
      const dbId = await resolveMosqueDbId(client, req.params.id)
      if (!dbId) return res.status(404).json({ error: 'Mosque not found' })
      const { rows } = await client.query(
        `SELECT m.name FROM mosque_assignments a INNER JOIN mosques m ON m.id = a.mosque_id
         WHERE a.user_id = $1 AND a.mosque_id = $2`,
        [req.params.userId, dbId],
      )
      if (!rows.length) return res.json({ ok: true })
      await unassignMosque(client, req.params.userId, dbId)
      const reason = String(req.body?.reason || '').trim().slice(0, 500)
      await tell(
        client,
        [req.params.userId],
        dbId,
        `You are no longer an admin of ${rows[0].name}`,
        reason || 'The PrayNow team removed your admin access. Contact us if this is a mistake.',
      )
      res.json({ ok: true })
    })
  } catch (err) {
    console.error('unassign failed', err)
    res.status(500).json({ error: 'Could not remove the admin' })
  }
})

// --- Mosque admins: step down from a mosque, or move the account to a new mobile number ---

router.get('/me/admin-changes', authMiddleware, async (req, res) => {
  try {
    await withClient(async (client) => {
      const user = await currentUser(client, req.user.sub)
      if (!user) return res.status(401).json({ error: 'Invalid token' })
      const changes = await changesFor(client, user.id)
      // After a number change the old login should not stay signed in on the old phone.
      const issuedAt = Number(req.user.iat || 0) * 1000
      const movedSince = changes.some(
        (c) => c.kind === 'change_mobile' && c.status === 'approved' && c.reviewedAt && Date.parse(c.reviewedAt) > issuedAt,
      )
      if (movedSince) return res.json({ changes, signOut: true })
      const session = user.role !== req.user.role ? { token: signToken(user), user: publicUser(user) } : {}
      res.json({ changes, ...session })
    })
  } catch (err) {
    console.error('load admin changes failed', err)
    res.status(500).json({ error: 'Could not load your requests' })
  }
})

router.post('/me/admin-changes', authMiddleware, async (req, res) => {
  try {
    await withClient(async (client) => {
      const user = await currentUser(client, req.user.sub)
      if (!user) return res.status(401).json({ error: 'Invalid token' })
      if (user.role !== 'mosque_manager') return res.status(403).json({ error: 'Only mosque admins can send this request.' })
      const kind = String(req.body?.kind || '')
      const mosqueDbId = kind === 'step_down' ? await resolveMosqueDbId(client, String(req.body?.mosqueId || '')) : null
      if (kind === 'step_down' && !mosqueDbId) return res.status(404).json({ error: 'Mosque not found' })
      const result = await createChange(client, { user, kind, mosqueDbId, newMobile: req.body?.newMobile, note: req.body?.note })
      if (result.error) return res.status(result.status || 400).json({ error: result.error })
      res.status(201).json(result)
    })
  } catch (err) {
    console.error('create admin change failed', err)
    res.status(500).json({ error: 'Could not send the request' })
  }
})

router.get('/admin/admin-changes', authMiddleware, requireRole('admin'), async (req, res) => {
  try {
    const status = ['pending', 'approved', 'rejected', 'all'].includes(req.query.status) ? req.query.status : 'pending'
    res.json({ changes: await withClient((client) => listChanges(client, status)) })
  } catch (err) {
    console.error('list admin changes failed', err)
    res.status(500).json({ error: 'Could not load requests' })
  }
})

router.post('/admin/admin-changes/:changeId/:decision', authMiddleware, requireRole('admin'), async (req, res) => {
  const { decision } = req.params
  if (!['approve', 'reject'].includes(decision)) return res.status(404).json({ error: 'Not found' })
  try {
    await withClient(async (client) => {
      const result = await reviewChange(client, req.params.changeId, decision === 'approve', req.user.sub, req.body?.reviewNote)
      if (result.error) return res.status(result.status || 400).json({ error: result.error })
      res.json(result)
    })
  } catch (err) {
    console.error('review admin change failed', err)
    res.status(500).json({ error: 'Could not save the decision' })
  }
})

// Anyone signed in can fix the name on their account. The name is in the token, so a new one comes back.
router.patch('/me/profile', authMiddleware, async (req, res) => {
  const name = String(req.body?.name || '').trim().replace(/\s+/g, ' ')
  if (name.length < 2 || name.length > 120) return res.status(400).json({ error: 'Enter a name between 2 and 120 letters.' })
  try {
    await withClient(async (client) => {
      const user = await currentUser(client, req.user.sub)
      if (!user) return res.status(401).json({ error: 'Invalid token' })
      await client.query(`UPDATE users SET full_name = $2, updated_at = NOW() WHERE id = $1`, [user.id, name])
      const updated = { ...user, full_name: name }
      res.json({ token: signToken(updated), user: publicUser(updated) })
    })
  } catch (err) {
    console.error('profile update failed', err)
    res.status(500).json({ error: 'Could not save your name' })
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
