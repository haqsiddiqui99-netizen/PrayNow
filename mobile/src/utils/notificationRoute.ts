import type { Href } from 'expo-router'
import type { TranslationKey } from '@/src/i18n/translations'
import type { AppNotification } from '@/src/services/api'
import { isAppAdmin, isMosqueAdmin } from '@/src/utils/roles'

export const TYPE_LABEL: Record<AppNotification['type'], TranslationKey> = {
  announcement: 'inbox.typeAnnouncement',
  live_announcement: 'inbox.typeAnnouncement',
  azan_alert: 'inbox.typeAzan',
  facilities: 'inbox.typeFacilities',
  timings: 'inbox.typeTimings',
  correction: 'inbox.typeCorrection',
  janaza: 'inbox.typeJanaza',
  request: 'inbox.typeRequest',
  need: 'inbox.typeNeed',
  donation: 'inbox.typeDonation',
  receipt: 'inbox.typeDonation',
  pay_details: 'inbox.typeDonation',
  password_reset: 'inbox.typePasswordReset',
  itikaf: 'inbox.typeItikaf',
  itikaf_request: 'inbox.typeItikaf',
  times_check: 'inbox.typeTimings',
  app_problem: 'inbox.typeProblem',
  nikah: 'nikah.word',
  nikah_request: 'nikah.word',
  class_place: 'inbox.typeClass',
  class_request: 'inbox.typeClass',
}

type RoleUser = Parameters<typeof isAppAdmin>[0]

/** The page behind the button in a notification's window. Null means there is none. */
export function notificationHref(item: { type: string; mosqueId: string | null }, user: RoleUser): Href | null {
  if (item.type === 'request') return isAppAdmin(user) ? '/admin/mosque-requests' : '/submit-mosque'
  if (item.type === 'correction' && isAppAdmin(user)) return '/admin/corrections'
  if (item.type === 'correction' && isMosqueAdmin(user)) return '/(tabs)/my-mosque'
  if (item.type === 'password_reset') return isAppAdmin(user) ? '/admin/password-resets' : null
  const asksMosque = item.type === 'itikaf_request' || item.type === 'class_request' || item.type === 'nikah_request'
  if (asksMosque && isMosqueAdmin(user) && !isAppAdmin(user)) return '/(tabs)/my-mosque'
  if (asksMosque && isAppAdmin(user) && item.mosqueId) return `/admin/mosque/${item.mosqueId}`
  if (item.type === 'times_check' && isMosqueAdmin(user)) return item.mosqueId ? `/admin/mosque/${item.mosqueId}` : '/admin/my-mosques'
  if (item.type === 'app_problem') return isAppAdmin(user) ? '/admin/app-problems' : null
  if (item.type === 'receipt') return '/donations'
  if (item.type === 'donation' || item.type === 'pay_details') return isAppAdmin(user) ? '/admin/donations' : '/(tabs)/my-mosque'
  if (item.mosqueId) return `/mosque/${item.mosqueId}`
  return null
}
