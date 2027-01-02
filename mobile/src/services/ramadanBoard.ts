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
  /** Families can offer to give a day's iftar. */
  iftarGive: boolean
  /** About how many come each day, 0 when not said. */
  iftarPeople: number
  itikaf: 'none' | 'ask' | 'places'
  itikafPlaces: number
  itikafNote: string
  itikafLeft: number
}
/** Days are days of Ramadan, 1 to 30. `part` ones have only a part given so far. `names` are those people chose to show. */
export type IftarGive = { people: number; days: number; taken: number[]; part: number[]; names: { day: number; name: string }[] }
export type MosqueBoard = RamadanBoard & { mosqueId: string; give?: IftarGive | null }

export type IftarWhat = 'whole' | 'part'
export type MyIftarOffer = { id: string; mosqueId: string; day: number; what: IftarWhat; note: string; status: ItikafStatus }
export type IftarOffer = { id: string; day: number; what: IftarWhat; note: string; showName: boolean; status: ItikafStatus; name: string; mobile: string }
/** `closed` are days the mosque marked itself, `off` those it serves no iftar. */
export type ManagerIftar = { days: number; closed: number[]; off: number[]; offers: IftarOffer[] }

export type ItikafStay = 'ten' | 'some'
export type ItikafStatus = 'waiting' | 'accepted' | 'declined'
export type MyItikaf = { id: string; mosqueId: string; mosqueName: string; stay: ItikafStay; status: ItikafStatus }
export type ItikafRequest = { id: string; name: string; mobile: string; stay: ItikafStay; note: string; status: ItikafStatus }

export type ManagerBoard = { ramadan: RamadanDates | null; board: RamadanBoard | null; requests: ItikafRequest[]; iftar?: ManagerIftar | null }

export const fetchManagerBoard = (mosqueId: string) => apiRequest<ManagerBoard>('GET', `/manager/mosques/${mosqueId}/ramadan`)
export const saveManagerBoard = (mosqueId: string, key: string, board: RamadanBoard) =>
  apiRequest<ManagerBoard & { now: EidNow }>('PUT', `/manager/mosques/${mosqueId}/ramadan`, { key, ...board })
export const answerItikaf = (id: string, status: 'accepted' | 'declined') =>
  apiRequest<ManagerBoard & { now: EidNow }>('PUT', `/manager/itikaf/${id}`, { status })

export const answerIftarOffer = (id: string, status: 'accepted' | 'declined') =>
  apiRequest<ManagerBoard & { now: EidNow }>('PUT', `/manager/iftar/${id}`, { status })
export const setIftarDay = (mosqueId: string, key: string, day: number, taken: boolean) =>
  apiRequest<ManagerBoard & { now: EidNow }>('PUT', `/manager/mosques/${mosqueId}/iftar-days`, { key, day, taken })

export const fetchMyIftarOffers = async () => (await apiRequest<{ offers: MyIftarOffer[] }>('GET', '/iftar')).offers
export const offerIftar = async (offer: { mosqueId: string; day: number; what: IftarWhat; note: string; showName: boolean }) =>
  (await apiRequest<{ offers: MyIftarOffer[] }>('POST', '/iftar', offer)).offers
export const cancelIftarOffer = async (id: string) => (await apiRequest<{ offers: MyIftarOffer[] }>('DELETE', `/iftar/${id}`)).offers

export const fetchMyItikaf = async () => (await apiRequest<{ requests: MyItikaf[] }>('GET', '/itikaf')).requests
export const askItikaf = async (mosqueId: string, stay: ItikafStay, note: string) =>
  (await apiRequest<{ requests: MyItikaf[] }>('POST', '/itikaf', { mosqueId, stay, note })).requests
export const cancelItikaf = async (id: string) => (await apiRequest<{ requests: MyItikaf[] }>('DELETE', `/itikaf/${id}`)).requests
