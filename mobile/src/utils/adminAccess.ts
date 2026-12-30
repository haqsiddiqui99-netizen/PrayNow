import type { TranslationKey } from '@/src/i18n/translations'
import type { Mosque } from '@/src/types'

/** What a mosque admin can be allowed to do. Same list as PERMISSIONS in server/src/services/mosquePermissions.js. */
export const PERMISSIONS = ['azan', 'messages', 'times', 'board', 'donations'] as const

export type Permission = (typeof PERMISSIONS)[number]

/** What this admin may do at a mosque. Missing for the app owner and on older servers: both mean everything. */
export type MosqueAccess = { permissions: Permission[]; isMain: boolean; role: string }

const OFFICE: Permission[] = ['messages', 'times', 'board', 'donations']
const ROLE_DEFAULTS: Record<string, Permission[]> = {
  imam: ['azan', 'messages', 'times', 'board'],
  moazzin: ['azan', 'times'],
  chairman: OFFICE,
  president: OFFICE,
  vice_president: OFFICE,
  secretary: OFFICE,
  joint_secretary: OFFICE,
  treasurer: ['board', 'donations'],
}

/** Everything that any of the roles needs. `roles` is one role or several separated by commas. */
export function defaultPermissions(roles: string): Permission[] {
  const wanted = roles.split(',').flatMap((role) => ROLE_DEFAULTS[role] ?? ['board'])
  return PERMISSIONS.filter((p) => wanted.includes(p))
}

/** The switches after the roles change. Ones that were set by hand for this person stay as they are. */
export function permissionsAfter(before: string, after: string, current: Permission[]): Permission[] {
  const next = defaultPermissions(after)
  if (!before) return next
  const usual = defaultPermissions(before)
  return PERMISSIONS.filter((p) => (usual.includes(p) === next.includes(p) || current.includes(p) !== usual.includes(p) ? current.includes(p) : next.includes(p)))
}

/** The main admin always has everything except Donations, which stays a switch of its own. */
export const withMain = (permissions: Permission[]) => PERMISSIONS.filter((p) => p !== 'donations' || permissions.includes(p))

export const samePermissions = (a: Permission[], b: Permission[]) => PERMISSIONS.every((p) => a.includes(p) === b.includes(p))

export const can = (mosque: Mosque | null | undefined, permission: Permission) =>
  !mosque?.myAccess || mosque.myAccess.permissions.includes(permission)

export const permissionLabel = (permission: Permission): TranslationKey => `access.${permission}`
