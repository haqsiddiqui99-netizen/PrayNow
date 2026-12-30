import { apiRequest } from '@/src/services/api'
import type { PrayerName } from '@/src/types'

/** How many followers said the times are right or wrong in the last 30 days. */
export type TimeAnswers = { yes: number; no: number }
export type OldTimes = TimeAnswers & {
  id: string
  name: string
  area: string
  checkedAt: string | null
  remindedAt: string | null
  admins: { name: string; mobile: string }[]
}

export const fetchTimeAnswers = (mosqueId: string) => apiRequest<TimeAnswers>('GET', `/manager/mosques/${mosqueId}/times-check`)
export const confirmTimes = (mosqueId: string) => apiRequest<{ timesCheckedAt: string }>('PUT', `/manager/mosques/${mosqueId}/times-check`)
export const sendTimeAnswer = (mosqueId: string, body: { prayer: PrayerName; jamat: string; right: boolean }) =>
  apiRequest<{ ok: boolean }>('POST', `/mosques/${mosqueId}/time-answer`, body)
export const fetchOldTimes = async () => (await apiRequest<{ mosques: OldTimes[] }>('GET', '/admin/old-times')).mosques
