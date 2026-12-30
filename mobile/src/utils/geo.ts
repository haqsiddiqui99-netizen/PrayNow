import type { RoadDistances } from '@/src/services/api'
import type { Mosque } from '@/src/types'

const DRIVE_SPEED_KMH = 28

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLng = ((lng2 - lng1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

/** Roads are longer than the straight line. Used only until the real way is known. */
const ROAD_FACTOR = 1.3
/** Up to here people are shown the way on foot, which is the shortest. */
const WALK_KM = 2

/** 50 m steps below a kilometre, 100 m steps above. */
const tidyKm = (km: number) => (km < 0.975 ? Math.max(1, Math.round(km * 20)) / 20 : Math.round(km * 10) / 10)

/** Gives each mosque its distance by road from the person, or an estimate where the road is not known. */
export function applyUserDistances(mosques: Mosque[], userLat: number, userLng: number, roads: RoadDistances | null = null): Mosque[] {
  return mosques.map((mosque) => {
    const [foot, car] = roads?.[String(mosque.id)] ?? [null, null]
    const guess = haversineKm(userLat, userLng, mosque.lat, mosque.lng) * ROAD_FACTOR
    const walkKm = (foot ?? car ?? guess * 1000) / 1000
    const driveKm = (car ?? foot ?? guess * 1000) / 1000
    const distanceBy = walkKm <= WALK_KM && !(foot === null && car !== null) ? 'walking' : 'driving'
    const distance = tidyKm(distanceBy === 'walking' ? walkKm : driveKm)
    const travelMinutes = Math.max(1, Math.round((driveKm / DRIVE_SPEED_KMH) * 60))
    return { ...mosque, distance, distanceBy, distanceIsEstimate: foot === null && car === null, walkKm, driveKm, travelMinutes }
  })
}

export function formatLocationLabel(city: string, area: string, country: string): string {
  if (area && area !== city) return `${area}, ${city}`
  if (city) return `${city}, ${country}`
  return country
}
