import { getApiBaseUrl } from '@/src/config/api'
import { apiRequest } from '@/src/services/api'

/** How far this admin is with looking after the times. `path` is the certificate's own page, once it was given. */
export type MyCertificate = {
  status: 'counting' | 'waiting' | 'given'
  path: string | null
  days: number
  due: boolean
  blocked: 'report' | 'answers' | null
}
type Base = { id: string; mosqueId: string; mosque: string; area: string; name: string; role: string }
export type WaitingCertificate = Base & { mobile: string; checks: number; lastCheck: string | null; yes: number; no: number; reports: number }
export type GivenCertificate = Base & { givenAt: string; path: string }
export type Certificates = { waiting: WaitingCertificate[]; given: GivenCertificate[] }

export const NEEDED_DAYS = 30
export const certificateUrl = (path: string) => `${getApiBaseUrl()}${path}`

/** Null for someone who may not change the times. */
export const fetchMyCertificate = async (mosqueId: string) =>
  (await apiRequest<{ certificate: MyCertificate | null }>('GET', `/manager/mosques/${mosqueId}/certificate`)).certificate

export const fetchCertificates = () => apiRequest<Certificates>('GET', '/admin/certificates')
export const giveCertificate = (id: string, name: string, role: string) => apiRequest<Certificates>('POST', `/admin/certificates/${id}/give`, { name, role })
export const certificateLater = (id: string) => apiRequest<Certificates>('POST', `/admin/certificates/${id}/later`)
export const takeBackCertificate = (id: string) => apiRequest<Certificates>('DELETE', `/admin/certificates/${id}`)
