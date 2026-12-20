import type { Href } from 'expo-router'
import { isAppAdmin, isMosqueAdmin } from '@/src/utils/roles'

type RoleUser = Parameters<typeof isAppAdmin>[0]

/** Where tapping a notification leads, in the inbox and in the pop-up. Null means stay on the inbox. */
export function notificationHref(item: { type: string; mosqueId: string | null }, user: RoleUser): Href | null {
  if (item.type === 'request') return isAppAdmin(user) ? '/admin/mosque-requests' : '/submit-mosque'
  if (item.type === 'correction' && isAppAdmin(user)) return '/admin/corrections'
  if (item.type === 'correction' && isMosqueAdmin(user)) return '/(tabs)/my-mosque'
  if (item.type === 'receipt') return '/donations'
  if (item.type === 'donation' || item.type === 'pay_details') return isAppAdmin(user) ? '/admin/donations' : '/(tabs)/my-mosque'
  if (item.mosqueId) return `/mosque/${item.mosqueId}`
  return null
}
