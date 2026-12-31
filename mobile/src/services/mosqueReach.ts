import { apiRequest } from '@/src/services/api'

/** The last seven days at a mosque. `notes` is null for someone who is not on its team. */
export type MosqueWeek = { heard: number; thanked: number; followers: number; newFollowers: number; notes: boolean | null }

export const fetchMosqueWeek = (mosqueId: string) => apiRequest<MosqueWeek>('GET', `/manager/mosques/${mosqueId}/week`)
export const setWeekNotes = (mosqueId: string, on: boolean) =>
  apiRequest<{ notes: boolean | null }>('PUT', `/manager/mosques/${mosqueId}/week-notes`, { on })
export const sayJazakAllah = (listenId: string) => apiRequest<{ ok: boolean }>('POST', '/azan/thanks', { listenId })
