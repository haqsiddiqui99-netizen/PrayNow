/** What a mosque admin can be allowed to do. Same list as PERMISSIONS in mobile/src/utils/adminAccess.ts. */
export const PERMISSIONS = ['azan', 'messages', 'times', 'board', 'donations']

/** Only the app owner gives this one: it controls the bank details people send money to. */
const OWNER_ONLY = 'donations'
export const TEAM_PERMISSIONS = PERMISSIONS.filter((p) => p !== OWNER_ONLY)

const OFFICE = ['messages', 'times', 'board', 'donations']
const ROLE_DEFAULTS = {
  imam: ['azan', 'messages', 'times', 'board'],
  moazzin: ['azan', 'times'],
  chairman: OFFICE,
  president: OFFICE,
  vice_president: OFFICE,
  secretary: OFFICE,
  joint_secretary: OFFICE,
  treasurer: ['board', 'donations'],
}

/**
 * Starting settings for a role, or for several separated by commas: everything any of them needs.
 * A role that is not listed gets the mosque board only.
 */
export function defaultPermissions(roles) {
  const wanted = String(roles || '').split(',').flatMap((role) => ROLE_DEFAULTS[role] || ['board'])
  return PERMISSIONS.filter((p) => wanted.includes(p))
}

export const cleanPermissions = (list) => PERMISSIONS.filter((p) => Array.isArray(list) && list.includes(p))
export const savedPermissions = (list) => cleanPermissions(list).join(',')

/** Reads an assignment row. NULL is full access: admins from before permissions keep what they had. */
export function permissionsOf(row) {
  if (row.permissions == null) return [...PERMISSIONS]
  const own = cleanPermissions(String(row.permissions).split(','))
  return row.is_main ? PERMISSIONS.filter((p) => p !== OWNER_ONLY || own.includes(p)) : own
}

/** What this person may do at a mosque, or null when it is not theirs. The app owner may do everything. */
export async function accessAt(client, user, mosqueDbId) {
  if (user.role === 'admin') return { owner: true, isMain: false, role: '', permissions: [...PERMISSIONS] }
  const { rows } = await client.query(
    `SELECT permissions, is_main, role_at_mosque FROM mosque_assignments WHERE user_id = $1 AND mosque_id = $2`,
    [user.sub, mosqueDbId],
  )
  if (!rows[0]) return null
  return { owner: false, isMain: Boolean(rows[0].is_main), role: rows[0].role_at_mosque || '', permissions: permissionsOf(rows[0]) }
}

/** Why this person may not do something, or '' when they may. `need` is one permission, or several of which one is enough. */
export async function denied(client, user, mosqueDbId, need) {
  const access = await accessAt(client, user, mosqueDbId)
  if (!access) return 'Not assigned to this mosque'
  if (!need || need.length === 0 || [need].flat().some((p) => access.permissions.includes(p))) return ''
  return 'You do not have access to this. Ask your main admin or PrayNow.'
}

/** Active admins of a mosque who hold a permission. */
export async function adminIdsWith(client, mosqueDbId, need) {
  const { rows } = await client.query(
    `SELECT a.user_id, a.permissions, a.is_main FROM mosque_assignments a
     INNER JOIN users u ON u.id = a.user_id
     WHERE a.mosque_id = $1 AND u.is_active = TRUE`,
    [mosqueDbId],
  )
  return rows.filter((r) => permissionsOf(r).includes(need)).map((r) => r.user_id)
}
