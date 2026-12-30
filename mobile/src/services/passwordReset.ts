import { apiRequest } from '@/src/services/api'
import type { AppUser } from '@/src/services/authStorage'

export type PasswordReset = {
  userId: string
  name: string
  mobile: string
  role: string
  status: 'waiting' | 'sent'
  requestedAt: string
  sentAt: string | null
}

export const requestPasswordReset = (mobile: string) =>
  apiRequest<{ ok: true }>('POST', '/password-reset/request', { mobile })

export const completePasswordReset = (mobile: string, code: string, password: string) =>
  apiRequest<{ token: string; user: AppUser }>('POST', '/password-reset/complete', { mobile, code, password })

export const fetchPasswordResets = () =>
  apiRequest<{ resets: PasswordReset[]; waiting: number }>('GET', '/admin/password-resets')

/** The server shows a code only this once. Making another one replaces it. */
export const makeResetCode = (userId: string) =>
  apiRequest<{ code: string; hours: number }>('POST', `/admin/password-resets/${userId}/code`, {})

export const dismissPasswordReset = (userId: string) =>
  apiRequest<{ ok: true }>('POST', `/admin/password-resets/${userId}/dismiss`, {})
