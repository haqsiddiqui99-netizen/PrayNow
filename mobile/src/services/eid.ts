import { apiRequest } from '@/src/services/api'
import type { MosqueBoard } from '@/src/services/ramadanBoard'

/** `date` and `expected` are days such as "2027-03-10". `date` is the confirmed one once the moon is sighted. */
export type Eid = {
  key: string
  kind: 'fitr' | 'adha'
  date: string
  expected: string
  confirmed: boolean
  /** The days the app owner may confirm. Missing on older servers. */
  days?: string[]
}

/** The Ramadan running or coming. `date` is its first day, and `eid` the day after its last. */
export type RamadanDates = {
  key: string
  date: string
  confirmed: boolean
  eid: string
  eidConfirmed: boolean
  days: string[]
}

/** An empty place means the namaz is at the mosque. Jamats are in time order, e.g. "7:00 AM". */
export type EidTimes = { mosqueId: string; jamats: string[]; place: string; note: string }

/** `eid` is set only from 10 days before until Eid day. `next` is the coming one at any time of year. */
export type EidNow = { eid: Eid | null; next: Eid | null; mosques: EidTimes[]; ramadan?: RamadanDates | null; boards?: MosqueBoard[] }

export const fetchEid = () => apiRequest<EidNow>('GET', '/eid')

/** No jamats takes the times off. `notified` is null when nothing followers need to know has changed. */
export const saveEidTimes = (mosqueId: string, body: { key: string; jamats: string[]; place: string; note: string }) =>
  apiRequest<EidNow & { notified: number | null }>('PUT', `/manager/mosques/${mosqueId}/eid`, body)

/** Confirms the first day of Ramadan or the day of Eid; `key` says which. */
export const saveMoonDate = (key: string, date: string) =>
  apiRequest<EidNow & { notified: number }>('PUT', '/admin/eid/date', { key, date })
