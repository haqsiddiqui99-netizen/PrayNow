import type { TranslationKey } from '@/src/i18n/translations'
import type { Mosque, PersonContact } from '@/src/types'
import { COMMITTEE_ROLES, committeeRoleLabel, getMosqueCommittee, isCommitteeRole } from '@/src/utils/committee'
import { getMosqueImams, getMosqueMoazzins } from '@/src/utils/mosqueStaff'

export type MemberKind = 'imam' | 'moazzin' | 'committee'
export type Gender = 'male' | 'female' | ''

/** Someone listed for a mosque. `kind` is their first role; `roles` has them all, imam and mo'azzin first. */
export type Member = PersonContact & { kind: MemberKind; roles: string[] }

/** Role keys the owner can pick, in the order shown. */
export const MEMBER_ROLES = ['imam', 'moazzin', ...COMMITTEE_ROLES] as const
export type MemberRole = (typeof MEMBER_ROLES)[number]

const sameName = (a: PersonContact, b: PersonContact) => a.name.trim().toLowerCase() === b.name.trim().toLowerCase()
const digitsOf = (person: PersonContact) => (person.mobile || '').replace(/\D/g, '').slice(-10)

/** One person in two lists: the same name, with the same place in the owner's order or the same number. */
const samePerson = (a: PersonContact, b: PersonContact) =>
  sameName(a, b) && ((Boolean(a.order) && a.order === b.order) || (digitsOf(a).length === 10 && digitsOf(a) === digitsOf(b)))

/**
 * Imams, mo'azzins and committee as one list. People the owner has numbered come in that order (1, 2, 3…);
 * anyone without a number follows in the default order: imams, mo'azzins, then committee by role.
 * Someone with several roles is saved in each role's list, and comes back here as one person.
 */
export function getMosqueMembers(mosque: Mosque): Member[] {
  const groups: Array<{ kind: MemberKind; people: PersonContact[] }> = [
    { kind: 'imam', people: getMosqueImams(mosque) },
    { kind: 'moazzin', people: getMosqueMoazzins(mosque) },
    { kind: 'committee', people: getMosqueCommittee(mosque) },
  ]
  const keyed: Array<{ member: Member; key: number }> = []
  groups.forEach((group, groupIndex) => {
    group.people.forEach((person, index) => {
      const order = Number(person.order)
      const key = Number.isFinite(order) && order >= 1 ? order : 1000 + groupIndex * 100 + index
      const role = group.kind === 'committee' ? person.role?.trim() || 'member' : group.kind
      const known = keyed.find((k) => samePerson(k.member, person))
      if (!known) {
        keyed.push({ member: { ...person, kind: group.kind, roles: [role] }, key })
        return
      }
      const { member } = known
      if (!member.roles.includes(role)) member.roles.push(role)
      member.mobile ||= person.mobile
      member.photo ||= person.photo
      member.age ||= person.age
      member.gender ||= person.gender
      known.key = Math.min(known.key, key)
    })
  })
  return keyed.sort((a, b) => a.key - b.key).map(({ member }) => member)
}

export function memberRoleLabel(member: Member, t: (key: TranslationKey) => string) {
  return member.roles.map((role) => memberRoleName(role, t)).join(' · ')
}

export function memberRoleName(role: string, t: (key: TranslationKey) => string) {
  if (role === 'imam') return t('mosque.imam')
  if (role === 'moazzin') return t('mosque.moazzin')
  return committeeRoleLabel(role, t)
}

const isMemberRole = (role: string): role is MemberRole => MEMBER_ROLES.includes(role as MemberRole)
const inOrder = (roles: MemberRole[]) => MEMBER_ROLES.filter((role) => roles.includes(role))

/** Adds or takes off one role. The last one stays, as everyone listed has a role. */
export function toggleMemberRole(roles: MemberRole[], role: MemberRole) {
  const next = roles.includes(role) ? roles.filter((r) => r !== role) : inOrder([...roles, role])
  return next.length ? next : roles
}

/** One row of the owner / mosque admin form. Age is text while it is being typed. */
export type EditorMember = {
  /** At least one. */
  roles: MemberRole[]
  name: string
  mobile: string
  photo: string
  age: string
  gender: Gender
}

export function blankEditorMember(role: MemberRole = 'member'): EditorMember {
  return { roles: [role], name: '', mobile: '', photo: '', age: '', gender: '' }
}

export function toEditorMembers(mosque: Mosque): EditorMember[] {
  return getMosqueMembers(mosque).map((member) => ({
    roles: inOrder(member.roles.map((role) => (isMemberRole(role) ? role : 'member'))),
    name: member.name,
    mobile: member.mobile || '',
    photo: member.photo || '',
    age: member.age ? String(member.age) : '',
    gender: member.gender === 'male' || member.gender === 'female' ? member.gender : '',
  }))
}

/**
 * Splits the form rows back into the three lists the server stores; the row position becomes the order.
 * Someone with several roles goes into each list with the same order, so the mosque sheet and older apps
 * still find their imam and mo'azzin.
 */
export function fromEditorMembers(rows: EditorMember[]) {
  const imams: PersonContact[] = []
  const moazzins: PersonContact[] = []
  const committee: PersonContact[] = []
  let order = 0
  for (const row of rows) {
    const name = row.name.trim()
    if (!name) continue
    order += 1
    const age = Math.round(Number(row.age))
    const person: PersonContact = {
      name,
      mobile: row.mobile.trim(),
      photo: row.photo,
      age: Number.isFinite(age) && age >= 1 && age <= 120 ? age : null,
      gender: row.gender,
      order,
    }
    row.roles.forEach((role, index) => {
      // A photo can be large, so only the first copy carries it.
      const copy = index === 0 ? person : { ...person, photo: '' }
      if (role === 'imam') imams.push(copy)
      else if (role === 'moazzin') moazzins.push(copy)
      else committee.push({ ...copy, role })
    })
  }
  return { imams, moazzins, committee }
}
