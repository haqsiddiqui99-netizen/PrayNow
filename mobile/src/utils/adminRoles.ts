import type { TranslationKey } from '@/src/i18n/translations'
import { COMMITTEE_ROLES } from '@/src/utils/committee'

/** What a mosque admin is at their mosque. Same list as ADMIN_ROLES in server/src/services/mosqueAdmins.js. */
export const ADMIN_ROLES = ['imam', 'moazzin', ...COMMITTEE_ROLES, 'other'] as const

export type AdminRole = (typeof ADMIN_ROLES)[number]

/** Translated role, or '' when none has been chosen yet. */
export function adminRoleLabel(role: string | null | undefined, t: (key: TranslationKey) => string) {
  if (!role || !ADMIN_ROLES.includes(role as AdminRole)) return ''
  if (role === 'imam') return t('mosque.imam')
  if (role === 'moazzin') return t('mosque.moazzin')
  if (role === 'other') return t('manage.roleOther')
  return t(`committee.role.${role}` as TranslationKey)
}
