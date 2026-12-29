import { apiRequest } from '@/src/services/api'
import type { Permission } from '@/src/utils/adminAccess'

export type TeamMember = {
  id: string
  name: string
  mobile: string
  role: string
  permissions: Permission[]
  isMain: boolean
  donationsAsked: boolean
}

export type NewTeamMember = { fullName: string; mobile: string; role: string; password: string; permissions: Permission[] }

const path = (mosqueId: string) => `/manager/mosques/${encodeURIComponent(mosqueId)}/team`

export const fetchTeam = async (mosqueId: string) => (await apiRequest<{ team: TeamMember[] }>('GET', path(mosqueId))).team

/** `existingAccount`: they already use PrayNow, so they keep their own password. */
export const addTeamMember = (mosqueId: string, person: NewTeamMember) =>
  apiRequest<{ team: TeamMember[]; existingAccount: boolean }>('POST', path(mosqueId), person)

export const updateTeamMember = async (mosqueId: string, userId: string, body: { role: string; permissions: Permission[] }) =>
  (await apiRequest<{ team: TeamMember[] }>('PATCH', `${path(mosqueId)}/${userId}`, body)).team

export const removeTeamMember = async (mosqueId: string, userId: string) =>
  (await apiRequest<{ team: TeamMember[] }>('DELETE', `${path(mosqueId)}/${userId}`)).team

export const askForDonations = async (mosqueId: string, userId: string) =>
  (await apiRequest<{ team: TeamMember[] }>('POST', `${path(mosqueId)}/${userId}/ask-donations`)).team
