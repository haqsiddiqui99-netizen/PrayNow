import type { Href } from 'expo-router'
import type { TranslationKey } from '@/src/i18n/translations'
import type { AppNotification } from '@/src/services/api'
import type { MinePage } from '@/src/services/managerWaiting'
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
  imam_answer: 'imam.title',
  imam_request: 'imam.title',
  iftar: 'timings.eftari',
  iftar_request: 'timings.eftari',
  times_check: 'inbox.typeTimings',
  app_problem: 'inbox.typeProblem',
  nikah: 'nikah.word',
  nikah_request: 'nikah.word',
  azan_thanks: 'inbox.typeAzan',
  mosque_week: 'reached.weekTitle',
  certificate: 'cert.word',
  class_place: 'inbox.typeClass',
  class_request: 'inbox.typeClass',
}

/** The page of My mosque where an admin answers each of these. */
const MINE_PAGE: Record<string, MinePage> = {
  correction: 'details',
  itikaf_request: 'ramadan',
  iftar_request: 'ramadan',
  imam_request: 'ask',
  class_request: 'classes',
  nikah_request: 'nikah',
  donation: 'donations',
  pay_details: 'donations',
}

type RoleUser = Parameters<typeof isAppAdmin>[0]

/** The page behind the button in a notification's window. Null means there is none. */
export function notificationHref(item: { type: string; mosqueId: string | null }, user: RoleUser): Href | null {
  const mine: Href = { pathname: '/(tabs)/my-mosque', params: { open: MINE_PAGE[item.type] } }
  if (item.type === 'request') return isAppAdmin(user) ? '/admin/mosque-requests' : '/submit-mosque'
  if (item.type === 'correction' && isAppAdmin(user)) return '/admin/corrections'
  if (item.type === 'correction' && isMosqueAdmin(user)) return mine
  if (item.type === 'password_reset') return isAppAdmin(user) ? '/admin/password-resets' : null
  const asksMosque = item.type === 'itikaf_request' || item.type === 'iftar_request' || item.type === 'imam_request' || item.type === 'class_request' || item.type === 'nikah_request'
  if (asksMosque && isMosqueAdmin(user) && !isAppAdmin(user)) return mine
  if (asksMosque && isAppAdmin(user) && item.mosqueId) return `/admin/mosque/${item.mosqueId}`
  if (item.type === 'times_check' && isMosqueAdmin(user)) return item.mosqueId ? `/admin/mosque/${item.mosqueId}` : '/admin/my-mosques'
  if (item.type === 'certificate' && isAppAdmin(user)) return '/admin/certificates'
  if (item.type === 'certificate') return isMosqueAdmin(user) ? '/(tabs)/my-mosque' : null
  if (item.type === 'azan_thanks' || item.type === 'mosque_week') {
    if (isAppAdmin(user)) return item.mosqueId ? `/admin/mosque/${item.mosqueId}` : null
    return isMosqueAdmin(user) ? '/(tabs)/my-mosque' : null
  }
  if (item.type === 'app_problem') return isAppAdmin(user) ? '/admin/app-problems' : null
  if (item.type === 'receipt') return '/donations'
  if (item.type === 'donation' || item.type === 'pay_details') return isAppAdmin(user) ? '/admin/donations' : mine
  if (item.mosqueId) return `/mosque/${item.mosqueId}`
  return null
}
