import { apiRequest } from '@/src/services/api'

/** The details every mosque page needs. */
export type SetupId = 'times' | 'juma' | 'school' | 'facilities' | 'imam'
export type SetupItem = { id: SetupId; done: boolean }

/** `can` is what this admin may fill in, of the missing ones. The first admin can do the most. */
export type IncompleteMosque = {
  id: string
  name: string
  area: string
  missing: SetupId[]
  admins: { name: string; mobile: string; can: SetupId[] }[]
  askedAt: string | null
}

export const fetchIncomplete = async () => (await apiRequest<{ mosques: IncompleteMosque[] }>('GET', '/admin/mosque-setup')).mosques
export const markMosqueAsked = (id: string) => apiRequest<{ askedAt: string }>('POST', `/admin/mosque-setup/${id}/asked`)
export const markNoJuma = (id: string) => apiRequest<{ ok: boolean }>('POST', `/manager/mosques/${id}/no-juma`)
