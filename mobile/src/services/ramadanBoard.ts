import { apiRequest } from '@/src/services/api'
import type { EidNow, RamadanDates } from '@/src/services/eid'

/** What a mosque offers in Ramadan. 0, 'none' and '' mean the mosque did not say. */
export type RamadanBoard = {
  fitrah: number
  khatamNight: number
  iftar: 'none' | 'daily' | 'days'
  /** Weekdays, 0 for Sunday. */
  iftarDays: number[]
  iftarFor: 'all' | 'travellers' | 'needy'
  iftarNote: string
  itikaf: 'none' | 'ask' | 'places'
  itikafPlaces: number
  itikafNote: string
  itikafLeft: number
}
export type MosqueBoard = RamadanBoard & { mosqueId: string }

export type ItikafStay = 'ten' | 'some'
export type ItikafStatus = 'waiting' | 'accepted' | 'declined'
export type MyItikaf = { id: string; mosqueId: string; mosqueName: string; stay: ItikafStay; status: ItikafStatus }
export type ItikafRequest = { id: string; name: string; mobile: string; stay: ItikafStay; note: string; status: ItikafStatus }

export type ManagerBoard = { ramadan: RamadanDates | null; board: RamadanBoard | null; requests: ItikafRequest[] }

export const fetchManagerBoard = (mosqueId: string) => apiRequest<ManagerBoard>('GET', `/manager/mosques/${mosqueId}/ramadan`)
export const saveManagerBoard = (mosqueId: string, key: string, board: RamadanBoard) =>
  apiRequest<ManagerBoard & { now: EidNow }>('PUT', `/manager/mosques/${mosqueId}/ramadan`, { key, ...board })
export const answerItikaf = (id: string, status: 'accepted' | 'declined') =>
  apiRequest<ManagerBoard & { now: EidNow }>('PUT', `/manager/itikaf/${id}`, { status })

export const fetchMyItikaf = async () => (await apiRequest<{ requests: MyItikaf[] }>('GET', '/itikaf')).requests
export const askItikaf = async (mosqueId: string, stay: ItikafStay, note: string) =>
  (await apiRequest<{ requests: MyItikaf[] }>('POST', '/itikaf', { mosqueId, stay, note })).requests
export const cancelItikaf = async (id: string) => (await apiRequest<{ requests: MyItikaf[] }>('DELETE', `/itikaf/${id}`)).requests
