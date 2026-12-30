import * as Location from 'expo-location'
import { apiRequest } from '@/src/services/api'

/** A report waiting for the app owner: where the pin is, and where someone at the gate says it should be. */
export type PinReport = {
  id: string
  mosqueName: string
  area: string
  lat: number
  lng: number
  oldLat: number
  oldLng: number
  awayM: number
  accuracyM: number
  by: string
  byAdmin: boolean
  createdAt: string
}

export type GateFix = { lat: number; lng: number; accuracy: number }

/** The server refuses anything weaker. */
const GOOD_ENOUGH_M = 50
const VERY_GOOD_M = 15
const WAIT_MS = 15_000

/** Watches the GPS for a few seconds and keeps the best fix. `weak` when none was good enough. */
export async function readGate(): Promise<GateFix | 'denied' | 'weak'> {
  const permission = await Location.requestForegroundPermissionsAsync()
  if (permission.status !== 'granted') return 'denied'
  let best: GateFix | null = null
  let watch: Location.LocationSubscription | null = null
  let finish = () => {}
  const over = new Promise<void>((resolve) => (finish = resolve))
  const timer = setTimeout(finish, WAIT_MS)
  // The web accepts a fix of any age unless told otherwise; phones ignore maximumAge.
  const options = { accuracy: Location.Accuracy.BestForNavigation, distanceInterval: 0, timeInterval: 1000, maximumAge: 0 }
  try {
    watch = await Location.watchPositionAsync(
      options,
      ({ coords, timestamp }) => {
        // The first one can be from before, somewhere else.
        if (coords.accuracy === null || Date.now() - timestamp > 60_000) return
        if (!best || coords.accuracy < best.accuracy) best = { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy }
        if (coords.accuracy <= VERY_GOOD_M) finish()
      },
    )
    await over
  } finally {
    clearTimeout(timer)
    watch?.remove()
  }
  const fix = best as GateFix | null
  return fix && fix.accuracy <= GOOD_ENOUGH_M ? fix : 'weak'
}

export const sendPin = (mosqueId: string, fix: GateFix) => apiRequest<{ same?: boolean; sent?: boolean }>('POST', `/mosques/${mosqueId}/pin`, fix)
export const fetchPins = async () => (await apiRequest<{ pins: PinReport[] }>('GET', '/admin/pins')).pins
export const decidePin = (id: string, move: boolean) => apiRequest<{ ok: boolean }>('PUT', `/admin/pins/${id}`, { move })
