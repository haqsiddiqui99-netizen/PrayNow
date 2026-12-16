import type { TranslationKey } from '@/src/i18n/translations'
import type { Mosque, PersonContact } from '@/src/types'

/** Roles the owner can pick for a committee member. The key is what gets saved. */
export const COMMITTEE_ROLES = [
  'chairman',
  'president',
  'vice_president',
  'secretary',
  'joint_secretary',
  'treasurer',
  'mutawalli',
  'trustee',
  'member',
] as const

export type CommitteeRole = (typeof COMMITTEE_ROLES)[number]

export function isCommitteeRole(value: string | undefined): value is CommitteeRole {
  return COMMITTEE_ROLES.includes(value as CommitteeRole)
}

/** Translated role name; free text a mosque typed in is shown as it is. */
export function committeeRoleLabel(role: string | undefined, t: (key: TranslationKey) => string) {
  if (isCommitteeRole(role)) return t(`committee.role.${role}` as TranslationKey)
  return role?.trim() || t('committee.role.member')
}

/** Committee members that have a name, ordered by role (chairman first). */
export function getMosqueCommittee(mosque: Mosque): PersonContact[] {
  const order = (role?: string) => {
    const index = COMMITTEE_ROLES.indexOf(role as CommitteeRole)
    return index === -1 ? COMMITTEE_ROLES.length : index
  }
  return (mosque.committee ?? [])
    .filter((person) => person?.name?.trim())
    .map((person, position) => ({ person, position }))
    .sort((a, b) => order(a.person.role) - order(b.person.role) || a.position - b.position)
    .map(({ person }) => person)
}
