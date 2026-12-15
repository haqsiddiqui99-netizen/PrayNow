import type { Mosque } from '@/src/types'

/** Places that hold only Friday prayer or only Taraweeh have no daily prayer schedule. */
export function hasDailyPrayers(mosque: Pick<Mosque, 'venueType'>): boolean {
  return mosque.venueType !== 'juma_only' && mosque.venueType !== 'taraweeh_only'
}
