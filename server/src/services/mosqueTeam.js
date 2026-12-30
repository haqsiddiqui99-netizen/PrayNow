import { randomUUID } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { tell, unassignMosque } from './adminChanges.js'
import { cleanRoles, tenDigits } from './mosqueAdmins.js'
import { TEAM_PERMISSIONS, cleanPermissions, defaultPermissions, permissionsOf, savedPermissions } from './mosquePermissions.js'

const MAX_TEAM = 20
const fail = (error, status = 400, field) => ({ error, status, field })

const LABELS = { azan: 'Live azan', messages: 'Announcements', times: 'Prayer times', board: 'Mosque board', donations: 'Donations' }
const inWords = (permissions) => permissions.map((p) => LABELS[p]).join(', ') || 'nothing yet'

async function ownerIds(client) {
  const { rows } = await client.query(`SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE`)
  return rows.map((r) => r.id)
}

async function nameOfMosque(client, mosqueDbId) {
  const { rows } = await client.query('SELECT name FROM mosques WHERE id = $1', [mosqueDbId])
  return rows[0]?.name || 'your mosque'
}

async function memberRow(client, mosqueDbId, userId) {
  const { rows } = await client.query(
    `SELECT u.id, u.full_name, u.mobile, a.role_at_mosque, a.permissions, a.is_main, a.donations_asked_at
     FROM mosque_assignments a INNER JOIN users u ON u.id = a.user_id
     WHERE a.mosque_id = $1 AND a.user_id::text = $2`,
    [mosqueDbId, String(userId)],
  )
  return rows[0] || null
}

export async function listTeam(client, mosqueDbId) {
  const { rows } = await client.query(
    `SELECT u.id, u.full_name, u.mobile, a.role_at_mosque, a.permissions, a.is_main, a.donations_asked_at
     FROM mosque_assignments a INNER JOIN users u ON u.id = a.user_id
     WHERE a.mosque_id = $1 AND u.is_active = TRUE ORDER BY u.full_name`,
    [mosqueDbId],
  )
  return {
    team: rows.map((r) => ({
      id: String(r.id),
      name: r.full_name || '',
      mobile: r.mobile || '',
      role: r.role_at_mosque || '',
      permissions: permissionsOf(r),
      isMain: Boolean(r.is_main),
      donationsAsked: Boolean(r.donations_asked_at),
    })),
  }
}

const forTeam = (list) => cleanPermissions(list).filter((p) => TEAM_PERMISSIONS.includes(p))
const firstWord = (name) => String(name || '').trim().toLowerCase().split(/\s+/)[0]

/** A main admin adds someone to their own mosque: a new login, or a PrayNow account that already exists. */
export async function addMember(client, mosqueDbId, actor, body) {
  const name = String(body?.fullName || '').trim().slice(0, 120)
  const mobile = tenDigits(body?.mobile)
  const role = cleanRoles(body?.role)
  if (!name) return fail('Enter their full name', 400, 'name')
  if (mobile.length !== 10) return fail('Enter a 10-digit mobile number', 400, 'mobile')
  if (!role) return fail('Choose their role', 400, 'role')
  const { rows: size } = await client.query('SELECT user_id FROM mosque_assignments WHERE mosque_id = $1', [mosqueDbId])
  if (size.length >= MAX_TEAM) return fail(`A mosque can have up to ${MAX_TEAM} admins`)

  const permissions = forTeam(Array.isArray(body?.permissions) ? body.permissions : defaultPermissions(role))
  const { rows: found } = await client.query('SELECT id, full_name, role, is_active FROM users WHERE mobile = $1', [mobile])
  const existing = found[0]
  const password = String(body?.password || '').trim()
  if (existing) {
    // A wrong digit must not give a stranger the mosque's microphone, or show whose number it is.
    if (existing.role === 'admin' || existing.is_active === false || firstWord(existing.full_name) !== firstWord(name)) {
      return fail('This number belongs to a PrayNow account with another name. Check the number, or ask them for the name on their account.', 409, 'mobile')
    }
    if (size.some((r) => String(r.user_id) === String(existing.id))) return fail('They are already an admin of this mosque', 409, 'mobile')
  } else if (password.length < 6) {
    return fail('Password must be at least 6 characters', 400, 'password')
  }

  const id = existing?.id ?? randomUUID()
  const hash = existing ? '' : await bcrypt.hash(password, 10)
  await client.query('BEGIN')
  try {
    if (existing) {
      await client.query(`UPDATE users SET role = 'mosque_manager', updated_at = NOW() WHERE id = $1 AND role = 'app_user'`, [id])
    } else {
      await client.query(
        `INSERT INTO users (id, email, password_hash, full_name, mobile, role) VALUES ($1, $2, $3, $4, $5, 'mosque_manager')`,
        [id, `manager_${mobile}@app.praynow.local`, hash, name, mobile],
      )
    }
    await client.query(
      `INSERT INTO mosque_assignments (user_id, mosque_id, role_at_mosque, permissions) VALUES ($1, $2, $3, $4)`,
      [id, mosqueDbId, role, savedPermissions(permissions)],
    )
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK')
    if (err?.code === '23505') return fail('This number was just added', 409, 'mobile')
    throw err
  }
  const mosque = await nameOfMosque(client, mosqueDbId)
  await tell(client, [id], mosqueDbId, `You are now an admin of ${mosque}`, `You can use: ${inWords(permissions)}. Open PrayNow to find the My mosque tab.`)
  await tell(client, await ownerIds(client), mosqueDbId, `${actor.name} added an admin · ${mosque}`, `${name} (${mobile}): ${inWords(permissions)}.`)
  return { ...(await listTeam(client, mosqueDbId)), existingAccount: Boolean(existing) }
}

/** The person a main admin wants to change, or why they cannot. */
async function changeable(client, mosqueDbId, actor, userId) {
  const row = await memberRow(client, mosqueDbId, userId)
  if (!row) return fail('This person is not an admin of this mosque', 404)
  if (String(row.id) === String(actor.id)) return fail('You cannot change your own access. Ask PrayNow.', 403)
  if (row.is_main) return fail('Only PrayNow can change the main admin', 403)
  return { row }
}

/** A main admin changes a role or switches. Donations stays as the app owner left it. */
export async function updateMember(client, mosqueDbId, actor, userId, body) {
  const { row, ...problem } = await changeable(client, mosqueDbId, actor, userId)
  if (!row) return problem
  const role = cleanRoles(body?.role)
  if (!role) return fail('Choose their role')
  if (!Array.isArray(body?.permissions)) return fail('Choose what they can do')
  const before = permissionsOf(row)
  const next = [...forTeam(body.permissions), ...(before.includes('donations') ? ['donations'] : [])]
  await client.query(`UPDATE mosque_assignments SET role_at_mosque = $3, permissions = $4 WHERE user_id = $1 AND mosque_id = $2`, [
    row.id, mosqueDbId, role, savedPermissions(next),
  ])
  if (savedPermissions(before) !== savedPermissions(next)) {
    const mosque = await nameOfMosque(client, mosqueDbId)
    await tell(client, [row.id], mosqueDbId, `Your access changed · ${mosque}`, `You can use: ${inWords(next)}.`)
    await tell(client, await ownerIds(client), mosqueDbId, `${actor.name} changed access · ${mosque}`, `${row.full_name}: ${inWords(next)}.`)
  }
  return listTeam(client, mosqueDbId)
}

export async function removeMember(client, mosqueDbId, actor, userId) {
  const { row, ...problem } = await changeable(client, mosqueDbId, actor, userId)
  if (!row) return problem
  await unassignMosque(client, row.id, mosqueDbId)
  const mosque = await nameOfMosque(client, mosqueDbId)
  await tell(client, [row.id], mosqueDbId, `You are no longer an admin of ${mosque}`, `${actor.name} removed your admin access.`)
  await tell(client, await ownerIds(client), mosqueDbId, `${actor.name} removed an admin · ${mosque}`, `${row.full_name} (${row.mobile || '—'}).`)
  return listTeam(client, mosqueDbId)
}

/** A main admin asks the app owner to give someone Donations, themselves included. */
export async function askDonations(client, mosqueDbId, actor, userId) {
  const row = await memberRow(client, mosqueDbId, userId)
  if (!row) return fail('This person is not an admin of this mosque', 404)
  if (!permissionsOf(row).includes('donations') && !row.donations_asked_at) {
    await client.query('UPDATE mosque_assignments SET donations_asked_at = $3 WHERE user_id = $1 AND mosque_id = $2', [row.id, mosqueDbId, new Date()])
    const mosque = await nameOfMosque(client, mosqueDbId)
    await tell(
      client, await ownerIds(client), mosqueDbId,
      `Donations access asked for · ${mosque}`,
      `${actor.name} asks you to turn on Donations for ${row.full_name}. Open Mosque admins to decide.`,
    )
  }
  return listTeam(client, mosqueDbId)
}

/** The app owner sets a role, the switches, the main admin, or answers a request for Donations. */
export async function setAccess(client, mosqueDbId, userId, body) {
  const row = await memberRow(client, mosqueDbId, userId)
  if (!row) return fail('This person is not an admin of this mosque', 404)
  const { permissions, isMain, declineDonations } = body || {}
  const role = body?.role === undefined ? undefined : cleanRoles(body.role)
  if (role === '') return fail('Choose their role')
  if (permissions !== undefined && !Array.isArray(permissions)) return fail('Choose what they can do')
  if (role === undefined && permissions === undefined && typeof isMain !== 'boolean' && declineDonations !== true) return fail('Choose their role')
  const before = permissionsOf(row)
  const wasMain = Boolean(row.is_main)
  const main = typeof isMain === 'boolean' ? isMain : wasMain
  // NULL (full access) stays NULL until the owner sends switches.
  const saved = permissions === undefined ? (row.permissions ?? null) : savedPermissions(permissions)
  await client.query('BEGIN')
  try {
    if (main && !wasMain) await client.query('UPDATE mosque_assignments SET is_main = FALSE WHERE mosque_id = $1', [mosqueDbId])
    await client.query(
      `UPDATE mosque_assignments SET role_at_mosque = $3, permissions = $4, is_main = $5, donations_asked_at = $6
       WHERE user_id = $1 AND mosque_id = $2`,
      [
        row.id, mosqueDbId, role ?? row.role_at_mosque ?? '', saved, main,
        permissions !== undefined || declineDonations === true ? null : (row.donations_asked_at ?? null),
      ],
    )
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  }
  const after = permissionsOf({ permissions: saved, is_main: main })
  const mosque = await nameOfMosque(client, mosqueDbId)
  if (main && !wasMain) {
    await tell(client, [row.id], mosqueDbId, `You are the main admin of ${mosque}`, 'You can add people to the mosque team and choose what each of them can do. Open My mosque.')
  } else if (savedPermissions(before) !== savedPermissions(after) || main !== wasMain) {
    await tell(client, [row.id], mosqueDbId, `Your access changed · ${mosque}`, `${wasMain && !main ? 'You are no longer the main admin. ' : ''}You can use: ${inWords(after)}.`)
  }
  if (row.donations_asked_at && (permissions !== undefined || declineDonations === true)) {
    const { rows: mains } = await client.query('SELECT user_id FROM mosque_assignments WHERE mosque_id = $1 AND is_main = TRUE', [mosqueDbId])
    await tell(
      client, mains.map((m) => m.user_id), mosqueDbId,
      `Donations access ${after.includes('donations') ? 'given' : 'not given'} · ${mosque}`,
      `${row.full_name} ${after.includes('donations') ? 'can now use Donations.' : 'was not given Donations. Contact PrayNow if you need it.'}`,
    )
  }
  return { ok: true, role: role ?? row.role_at_mosque ?? '', permissions: after, isMain: main }
}
