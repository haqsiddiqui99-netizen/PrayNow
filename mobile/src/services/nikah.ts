import { apiRequest } from '@/src/services/api'

export type NikahPrayer = 'fajr' | 'dhuhr' | 'juma' | 'asr' | 'maghrib' | 'isha'
/** `day` is 'YYYY-MM-DD'. `startTime` is used only when `afterPrayer` is ''. */
export type NikahWhen = { day: string; afterPrayer: NikahPrayer | ''; startTime: string }

/** A mosque taking requests. `busy` are the days that are not free; it never says why. */
export type NikahMosque = { mosqueId: string; hasImam: boolean; fee: number; needs: string; busy: string[] }
export type NikahStatus = 'waiting' | 'offered' | 'confirmed' | 'declined'
type Request = NikahWhen & { id: string; needsImam: boolean; guests: number; note: string; status: NikahStatus; offer: NikahWhen | null }
export type MyNikah = Request & { mosqueId: string }
export type NikahRequest = Request & { name: string; mobile: string }

export type NikahSettings = { on: boolean; hasImam: boolean; perDay: number; fee: number; needs: string; closed: string[] }
export type ManagerNikah = { settings: NikahSettings | null; full: string[]; requests: NikahRequest[] }
export type NikahAnswer = { status: 'confirmed' | 'declined' } | ({ status: 'offered' } & NikahWhen)

type Mine = { requests: MyNikah[] }
export const fetchNikahMosques = async () => (await apiRequest<{ mosques: NikahMosque[] }>('GET', '/nikah')).mosques
export const fetchMyNikah = async () => (await apiRequest<Mine>('GET', '/nikah-requests')).requests
export const askNikah = async (mosqueId: string, form: NikahWhen & { needsImam: boolean; guests: number; note: string }) =>
  (await apiRequest<Mine>('POST', '/nikah-requests', { mosqueId, ...form })).requests
export const acceptNikahOffer = async (id: string) => (await apiRequest<Mine>('POST', `/nikah-requests/${id}/accept`)).requests
export const cancelNikah = async (id: string) => (await apiRequest<Mine>('DELETE', `/nikah-requests/${id}`)).requests

export const fetchManagerNikah = (mosqueId: string) => apiRequest<ManagerNikah>('GET', `/manager/mosques/${mosqueId}/nikah`)
export const saveNikahSettings = (mosqueId: string, settings: NikahSettings) =>
  apiRequest<ManagerNikah>('PUT', `/manager/mosques/${mosqueId}/nikah`, settings)
export const answerNikah = (id: string, answer: NikahAnswer) => apiRequest<ManagerNikah>('PUT', `/manager/nikah-requests/${id}`, answer)
