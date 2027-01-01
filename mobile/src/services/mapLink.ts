import * as Location from 'expo-location'
import { Platform } from 'react-native'
import { apiRequest } from '@/src/services/api'
import { placeFromText, shortMapLink, type Place } from '@/src/utils/mapPin'

/** Where the phone is, for pinning a mosque the person is standing at. */
export async function readMyPlace(): Promise<Place | 'denied' | 'failed'> {
  try {
    const permission = await Location.requestForegroundPermissionsAsync()
    if (permission.status !== 'granted') return 'denied'
    const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })
    return { lat: coords.latitude, lng: coords.longitude }
  } catch {
    return 'failed'
  }
}

/**
 * The place in pasted text. `sure` is false when the link only had a name, which the phone looked up:
 * that can be the next street. Null when the text holds no Google Maps link or position.
 * Throws with a message for the person when the link could not be read.
 */
export async function readPasted(text: string): Promise<{ place: Place; sure: boolean } | null> {
  const place = placeFromText(text)
  if (place) return { place, sure: true }
  const link = shortMapLink(text)
  if (!link) return null
  const found = await apiRequest<{ place?: Place; name?: string }>('POST', '/map-link', { link })
  if (found.place) return { place: found.place, sure: true }
  if (found.name && Platform.OS !== 'web') {
    const [hit] = await Location.geocodeAsync(found.name).catch(() => [])
    if (hit) return { place: { lat: hit.latitude, lng: hit.longitude }, sure: false }
  }
  throw new Error('')
}
