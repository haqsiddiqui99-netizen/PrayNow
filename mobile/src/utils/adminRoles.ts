import type { TranslationKey } from '@/src/i18n/translations'
import { COMMITTEE_ROLES } from '@/src/utils/committee'

/** What a mosque admin is at their mosque. Same list as ADMIN_ROLES in server/src/services/mosqueAdmins.js. */
export const ADMIN_ROLES = ['imam', 'moazzin', ...COMMITTEE_ROLES, 'other'] as const

export type AdminRole = (typeof ADMIN_ROLES)[number]

/** An admin's roles are saved as one text separated by commas, e.g. "imam,secretary". */
export const splitRoles = (roles: string | null | undefined) => ADMIN_ROLES.filter((role) => (roles ?? '').split(',').includes(role))

/** Adds or takes off one role, in the usual order. The last one stays, as an admin always has a role. */
export function toggleRole(roles: string, role: AdminRole) {
  const now = splitRoles(roles)
  const next = ADMIN_ROLES.filter((r) => (r === role ? !now.includes(r) : now.includes(r)))
  return (next.length ? next : now).join(',')
}

/** Translated roles, or '' when none has been chosen yet. */
export function adminRoleLabel(roles: string | null | undefined, t: (key: TranslationKey) => string) {
  return splitRoles(roles)
    .map((role) => oneRoleLabel(role, t))
    .join(', ')
}

function oneRoleLabel(role: AdminRole, t: (key: TranslationKey) => string) {
  if (role === 'imam') return t('mosque.imam')
  if (role === 'moazzin') return t('mosque.moazzin')
  if (role === 'other') return t('manage.roleOther')
  return t(`committee.role.${role}` as TranslationKey)
}
