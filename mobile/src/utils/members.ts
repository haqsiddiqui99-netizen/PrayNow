import type { TranslationKey } from '@/src/i18n/translations'
import type { Mosque, PersonContact } from '@/src/types'
import { COMMITTEE_ROLES, committeeRoleLabel, getMosqueCommittee, isCommitteeRole } from '@/src/utils/committee'
import { getMosqueImams, getMosqueMoazzins } from '@/src/utils/mosqueStaff'

export type MemberKind = 'imam' | 'moazzin' | 'committee'
export type Gender = 'male' | 'female' | ''

/** Someone listed for a mosque, with what kind of role they hold. */
export type Member = PersonContact & { kind: MemberKind }

/** Role keys the owner can pick, in the order shown. */
export const MEMBER_ROLES = ['imam', 'moazzin', ...COMMITTEE_ROLES] as const
export type MemberRole = (typeof MEMBER_ROLES)[number]

/**
 * Imams, mo'azzins and committee as one list. People the owner has numbered come in that order (1, 2, 3…);
 * anyone without a number follows in the default order: imams, mo'azzins, then committee by role.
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
      keyed.push({ member: { ...person, kind: group.kind }, key })
    })
  })
  return keyed.sort((a, b) => a.key - b.key).map(({ member }) => member)
}

export function memberRoleLabel(member: Member, t: (key: TranslationKey) => string) {
  if (member.kind === 'imam') return t('mosque.imam')
  if (member.kind === 'moazzin') return t('mosque.moazzin')
  return committeeRoleLabel(member.role, t)
}

/** One row of the owner / mosque admin form. Age is text while it is being typed. */
export type EditorMember = {
  role: string
  name: string
  mobile: string
  photo: string
  age: string
  gender: Gender
}

export function blankEditorMember(role: string = 'member'): EditorMember {
  return { role, name: '', mobile: '', photo: '', age: '', gender: '' }
}

export function toEditorMembers(mosque: Mosque): EditorMember[] {
  return getMosqueMembers(mosque).map((member) => ({
    role: member.kind === 'committee' ? (isCommitteeRole(member.role) ? member.role : 'member') : member.kind,
    name: member.name,
    mobile: member.mobile || '',
    photo: member.photo || '',
    age: member.age ? String(member.age) : '',
    gender: member.gender === 'male' || member.gender === 'female' ? member.gender : '',
  }))
}

/** Splits the form rows back into the three lists the server stores; the row position becomes the order. */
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
    if (row.role === 'imam') imams.push(person)
    else if (row.role === 'moazzin') moazzins.push(person)
    else committee.push({ ...person, role: isCommitteeRole(row.role) ? row.role : 'member' })
  }
  return { imams, moazzins, committee }
}
