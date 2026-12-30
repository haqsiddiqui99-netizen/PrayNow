import { apiRequest } from '@/src/services/api'

export const CLASS_KINDS = ['qaida', 'nazra', 'hifz', 'tajweed', 'deeniyat', 'urdu'] as const
export const CLASS_AUDIENCES = ['children', 'boys', 'girls', 'women', 'men', 'everyone'] as const
export const CLASS_PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const
export type ClassKind = (typeof CLASS_KINDS)[number]
export type ClassAudience = (typeof CLASS_AUDIENCES)[number]
export type ClassPrayer = (typeof CLASS_PRAYERS)[number]

export type ClassForm = {
  kind: ClassKind
  audience: ClassAudience
  /** 0 when the mosque did not say. */
  ageFrom: number
  ageTo: number
  /** Weekdays, 0 for Sunday. */
  days: number[]
  /** The class follows this namaz, or '' when it has its own `startTime`. */
  afterPrayer: ClassPrayer | ''
  startTime: string
  /** Rupees a month, 0 when free. */
  fee: number
  note: string
}
export type MosqueClass = ClassForm & { id: string; mosqueId: string; full: boolean }

export type ClassStatus = 'waiting' | 'accepted' | 'declined'
/** `age` is the child's, 0 when the person asked for themselves. */
export type MyClassRequest = { id: string; classId: string; age: number; status: ClassStatus }
export type ClassRequest = MyClassRequest & { kind: ClassKind; note: string; name: string; mobile: string }
export type ManagerClasses = { classes: MosqueClass[]; requests: ClassRequest[]; askRunning: boolean; hidden: boolean }

type Mine = { requests: MyClassRequest[] }
export const fetchClasses = async () => (await apiRequest<{ classes: MosqueClass[] }>('GET', '/classes')).classes
export const fetchMyClassRequests = async () => (await apiRequest<Mine>('GET', '/class-requests')).requests
export const askForPlace = async (classId: string, age: number, note: string) =>
  (await apiRequest<Mine>('POST', '/class-requests', { classId, age, note })).requests
export const cancelPlace = async (id: string) => (await apiRequest<Mine>('DELETE', `/class-requests/${id}`)).requests

export const fetchManagerClasses = (mosqueId: string) => apiRequest<ManagerClasses>('GET', `/manager/mosques/${mosqueId}/classes`)
export const saveClass = (mosqueId: string, id: string | null, form: ClassForm) =>
  id
    ? apiRequest<ManagerClasses>('PUT', `/manager/classes/${id}`, form)
    : apiRequest<ManagerClasses>('POST', `/manager/mosques/${mosqueId}/classes`, form)
export const setClassFull = (id: string, full: boolean) => apiRequest<ManagerClasses>('PUT', `/manager/classes/${id}/full`, { full })
export const removeClass = (id: string) => apiRequest<ManagerClasses>('DELETE', `/manager/classes/${id}`)
export const confirmClasses = (mosqueId: string) => apiRequest<ManagerClasses>('POST', `/manager/mosques/${mosqueId}/classes/running`)
export const answerClassRequest = (id: string, status: 'accepted' | 'declined') =>
  apiRequest<ManagerClasses>('PUT', `/manager/class-requests/${id}`, { status })
