import { apiRequest } from '@/src/services/api'

/** `date` and `expected` are days such as "2027-03-10". `date` is the confirmed one once the moon is sighted. */
export type Eid = { key: string; kind: 'fitr' | 'adha'; date: string; expected: string; confirmed: boolean }

/** An empty place means the namaz is at the mosque. Jamats are in time order, e.g. "7:00 AM". */
export type EidTimes = { mosqueId: string; jamats: string[]; place: string; note: string }

/** `eid` is set only from 10 days before until Eid day. `next` is the coming one at any time of year. */
export type EidNow = { eid: Eid | null; next: Eid | null; mosques: EidTimes[] }

export const fetchEid = () => apiRequest<EidNow>('GET', '/eid')

/** No jamats takes the times off. `notified` is null when nothing followers need to know has changed. */
export const saveEidTimes = (mosqueId: string, body: { key: string; jamats: string[]; place: string; note: string }) =>
  apiRequest<EidNow & { notified: number | null }>('PUT', `/manager/mosques/${mosqueId}/eid`, body)

export const saveEidDate = (key: string, date: string) =>
  apiRequest<EidNow & { notified: number }>('PUT', '/admin/eid/date', { key, date })
