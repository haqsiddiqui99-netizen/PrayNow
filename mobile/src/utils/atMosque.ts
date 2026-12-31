import type { Mosque } from '@/src/types'
import { haversineKm } from '@/src/utils/geo'

/** We know one pin for each mosque, not its walls. */
export const AT_MOSQUE_M = 60
/** A weaker fix could be a street away. */
export const GOOD_FIX_M = 50
/** Faster than a walk: someone passing by. */
const MAX_SPEED = 2.5
/** More than this on one spot are rough pins, not real neighbours. */
const MAX_MOSQUES = 3

export type Fix = { lat: number; lng: number; accuracy: number | null; speed: number | null }
/** `weak` means a better fix is worth waiting for. */
export type Place = { mosques: Mosque[]; weak: boolean }

const metres = (fix: Fix, mosque: Mosque) => haversineKm(fix.lat, fix.lng, mosque.lat, mosque.lng) * 1000

/** The mosque this position is at, the nearest first when there are two or three that close together. */
export function placeAtMosque(fix: Fix, mosques: Mosque[]): Place {
  const none = { mosques: [], weak: false }
  if (fix.speed !== null && fix.speed > MAX_SPEED) return none
  const pinned = mosques.filter((mosque) => mosque.lat && mosque.lng)
  const accuracy = fix.accuracy ?? Infinity
  if (accuracy > GOOD_FIX_M) return { mosques: [], weak: accuracy <= 500 && pinned.some((mosque) => metres(fix, mosque) <= AT_MOSQUE_M + accuracy) }
  const here = pinned
    .map((mosque) => ({ mosque, away: metres(fix, mosque) }))
    .filter(({ away }) => away <= AT_MOSQUE_M)
    .sort((a, b) => a.away - b.away)
    .map(({ mosque }) => mosque)
  return here.length > MAX_MOSQUES ? none : { mosques: here, weak: false }
}
