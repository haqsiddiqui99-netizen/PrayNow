import * as Location from 'expo-location'
import { usePathname } from 'expo-router'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AppState, Platform, type AppStateStatus } from 'react-native'
import {
  getSupportedCities,
  resolveCityByPincode,
  resolveSupportedCity,
  type SupportedCity,
} from '@/src/constants/cities'
import { useCityPrayer } from '@/src/context/CityPrayerContext'
import { LOCATION } from '@/src/data/mockData'
import {
  buildSavedLocation,
  isSameSavedLocation,
  loadSavedLocations,
  removeSavedLocation as removeSavedLocationFromStorage,
  upsertSavedLocation,
  type SavedLocation,
} from '@/src/services/savedLocations'
import { publishPosition } from '@/src/store/positionFeed'
import { formatLocationLabel, haversineKm } from '@/src/utils/geo'

/**
 * What came of looking for a place. `uncovered` means it is outside our cities:
 * the current city is then kept. `place` is empty when its name is not known.
 */
export type LocationResult = { status: 'ok' } | { status: 'uncovered'; place: string } | { status: 'failed' }

export interface UserLocation {
  lat: number
  lng: number
  label: string
  city: string
  region: string
  /** The part of the city, e.g. "Kakadeo". Empty when it is not known. */
  locality: string
  country: string
  isLive: boolean
  supportedCity: SupportedCity | null
  error?: string
}

type LocationContextValue = {
  location: UserLocation
  savedLocations: SavedLocation[]
  loading: boolean
  refresh: () => Promise<boolean>
  /** GPS for the city picker: switches only when the place is in one of our cities. */
  locateCity: () => Promise<LocationResult>
  selectCity: (city: SupportedCity) => Promise<void>
  selectSavedLocation: (saved: SavedLocation) => Promise<void>
  removeSavedLocation: (id: string) => Promise<void>
  searchAddress: (query: string) => Promise<LocationResult>
}

function toUserLocation(input: {
  lat: number
  lng: number
  city: string
  region: string
  locality?: string
  country: string
  isLive: boolean
}): UserLocation {
  const supportedCity = resolveSupportedCity(input.city, input.region)
  const locality = input.locality?.trim() ?? ''
  const cityNames = [input.city, supportedCity?.name].map((name) => name?.trim().toLowerCase())
  return {
    lat: input.lat,
    lng: input.lng,
    label: formatLocationLabel(input.city, input.region, input.country),
    city: input.city,
    region: input.region,
    locality: cityNames.includes(locality.toLowerCase()) ? '' : locality,
    country: input.country,
    isLive: input.isLive,
    supportedCity,
    error: undefined,
  }
}

async function persistLocation(loc: UserLocation) {
  const supported = loc.supportedCity
  const saved = buildSavedLocation({
    label: loc.label,
    city: supported?.name ?? loc.city,
    region: supported?.name ?? loc.region,
    country: supported?.country ?? loc.country,
    lat: supported?.lat ?? loc.lat,
    lng: supported?.lng ?? loc.lng,
    supportedCityId: supported?.id,
  })
  return upsertSavedLocation(saved)
}

const defaultLocation = toUserLocation({
  lat: LOCATION.lat,
  lng: LOCATION.lng,
  city: LOCATION.city,
  region: LOCATION.city,
  country: LOCATION.country,
  isLive: false,
})

/** Native GPS often fails indoors with "6000ms timeout exceeded" — keep UX quiet. */
const GPS_TIMEOUT_MS = 15000

/** A city chosen by hand is kept while the app is left for less than this. */
const KEEP_PICK_MS = 30 * 60_000

/** Smaller moves than this are not worth redrawing every list for. */
const SAME_SPOT_KM = 0.03

/** While the app is open the phone reports a move of this many metres, at most once in this time. */
const WATCH = { distanceInterval: 40, timeInterval: 15_000 }

/** Within this distance of the last place we looked up, the area and city are taken to be the same. */
const SAME_AREA_KM = 0.5

/** A phone's address lookup often fails just after opening, so it is tried again after these waits. */
const NAME_RETRY_MS = [5_000, 15_000, 30_000, 60_000, 120_000]

/** Without a place name (the web has no geocoder), a fix this close counts as being in the city. */
const CITY_REACH_KM = 30

function nearestCoveredCity(lat: number, lng: number): SupportedCity | null {
  let best: SupportedCity | null = null
  let bestKm = CITY_REACH_KM
  for (const city of getSupportedCities()) {
    const km = haversineKm(lat, lng, city.lat, city.lng)
    if (km <= bestKm) {
      best = city
      bestKm = km
    }
  }
  return best
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      },
    )
  })
}

function isTimeoutError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err)
  return /timeout/i.test(msg)
}

/** What the phone found in the last minutes, or null. It comes at once, before a new fix. */
const readRecentPosition = (minutes: number) =>
  Location.getLastKnownPositionAsync({ maxAge: minutes * 60_000, requiredAccuracy: 1000 }).catch(() => null)

/** Where the phone is now. An older fix is used only when a new one cannot be had. */
async function readFreshPosition(): Promise<Location.LocationObject | null> {
  // The web accepts a fix of any age unless told otherwise; phones ignore maximumAge.
  const options = { accuracy: Location.Accuracy.High, mayShowUserSettingsDialog: false, maximumAge: 0 }
  try {
    return await withTimeout(Location.getCurrentPositionAsync(options), GPS_TIMEOUT_MS, 'Location')
  } catch {
    return readRecentPosition(15)
  }
}

/** The part of the city an address is in. Some phones give it only inside the full address, just before the city. */
function localityOf(geo: Location.LocationGeocodedAddress | undefined): string {
  if (!geo) return ''
  if (geo.district) return geo.district
  const parts = (geo.formattedAddress ?? '').split(',').map((part) => part.trim())
  const cities = [geo.city, geo.subregion].flatMap((name) => (name ? [name.toLowerCase()] : []))
  let cityAt = parts.findIndex((part) => cities.includes(part.toLowerCase()))
  // "…, Kakadeo, Kanpur, Uttar Pradesh 208025, India": the city can be spelled its own way, just before the state.
  if (cityAt < 0 && geo.region) cityAt = parts.findIndex((part) => part.toLowerCase().startsWith(geo.region!.toLowerCase())) - 1
  const before = parts[cityAt - 1] ?? ''
  // House numbers and map codes such as "F8XR+2Q" are not a name; "Sector 62" is.
  return /^\d|\+/.test(before) ? '' : before
}

/**
 * Names the place at a position. With `coveredOnly`, a place outside our cities is reported instead.
 * `named` is false when the address lookup failed and only the city could be worked out.
 */
async function placeAt(
  pos: Location.LocationObject,
  coveredOnly: boolean,
): Promise<{ place: UserLocation; named: boolean } | { uncovered: string }> {
  let city = LOCATION.city
  let region = LOCATION.city
  let country = LOCATION.country
  let locality = ''
  let named = true
  try {
    const [geo] = await withTimeout(
      Location.reverseGeocodeAsync({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      }),
      8000,
      'Geocode',
    )
    const name = geo?.city || geo?.subregion || geo?.district
    if (!name) throw new Error('No place name')
    city = name
    region = geo.district || geo.subregion || geo.city || city
    country = geo.country || LOCATION.country
    locality = localityOf(geo)
  } catch {
    // The web has no address lookup, so there is nothing to try again.
    named = Platform.OS === 'web'
    // No place name: go by distance to our cities, or the default label when none is near
    const near = nearestCoveredCity(pos.coords.latitude, pos.coords.longitude)
    if (!near && coveredOnly) return { uncovered: '' }
    city = near?.name ?? LOCATION.city
    region = city
    country = near?.country ?? LOCATION.country
  }

  const place = toUserLocation({
    lat: pos.coords.latitude,
    lng: pos.coords.longitude,
    city,
    region,
    locality,
    country,
    isLive: true,
  })
  return coveredOnly && !place.supportedCity ? { uncovered: city } : { place, named }
}

/** A failed lookup does not take away an area name that is still right. */
function withKnownArea(found: { place: UserLocation; named: boolean }, now: UserLocation): UserLocation {
  const { place, named } = found
  const near = now.isLive && haversineKm(now.lat, now.lng, place.lat, place.lng) < SAME_AREA_KM
  return !named && near && place.supportedCity?.id === now.supportedCity?.id ? { ...place, locality: now.locality } : place
}

const LocationContext = createContext<LocationContextValue>({
  location: defaultLocation,
  savedLocations: [],
  loading: true,
  refresh: async () => false,
  selectCity: async () => {},
  selectSavedLocation: async () => {},
  removeSavedLocation: async () => {},
  locateCity: async () => ({ status: 'failed' }),
  searchAddress: async () => ({ status: 'failed' }),
})

export function LocationProvider({ children }: { children: ReactNode }) {
  const { fromApi, loading: citiesLoading, reload: reloadCityPrayer } = useCityPrayer()
  const pathname = usePathname()
  const [location, setLocation] = useState<UserLocation>(defaultLocation)
  const [savedLocations, setSavedLocations] = useState<SavedLocation[]>([])
  const [loading, setLoading] = useState(true)
  const [savedReady, setSavedReady] = useState(false)

  const locationRef = useRef(location)
  useEffect(() => {
    locationRef.current = location
  }, [location])
  /** Goes up with every change of place, so a slow GPS check never undoes a newer choice. */
  const changesRef = useRef(0)
  const pickedByHandRef = useRef(false)
  const leftAtRef = useRef<number | null>(null)
  const [inFront, setInFront] = useState(AppState.currentState !== 'background')
  /** The admin pages do not use the visitor's place, so never ask for it there. */
  const following = savedReady && inFront && !pathname.startsWith('/admin')
  /** Positions are handled one at a time; `next` is the newest one that came in meanwhile. */
  const queueRef = useRef<{ busy: boolean; next: Location.LocationObject | null; newest: number }>({ busy: false, next: null, newest: 0 })
  /** The last position whose area and city were looked up. */
  const lookedUpRef = useRef<{ lat: number; lng: number } | null>(null)
  /** The position still waiting for its name, and how often that was tried. */
  const retryRef = useRef<{ pos: Location.LocationObject | null; tries: number }>({ pos: null, tries: 0 })
  const [retry, setRetry] = useState(0)
  /** A position outside the cities known so far. The full list may still be loading. */
  const outsideRef = useRef<Location.LocationObject | null>(null)

  useEffect(() => {
    void (async () => {
      const saved = await loadSavedLocations()
      if (saved.length === 0) {
        const seeded = await persistLocation(defaultLocation)
        setSavedLocations(seeded)
        void reloadCityPrayer(defaultLocation.supportedCity?.name ?? defaultLocation.city)
        return
      }
      setSavedLocations(saved)
      const latest = saved[0]
      const next = toUserLocation({
        lat: latest.lat,
        lng: latest.lng,
        city: latest.city,
        region: latest.region,
        country: latest.country,
        isLive: false,
      })
      setLocation(next)
      void reloadCityPrayer(next.supportedCity?.name ?? next.city)
    })().finally(() => {
      setLoading(false)
      setSavedReady(true)
    })
  }, [reloadCityPrayer])

  const applyLocation = useCallback(
    async (next: UserLocation) => {
      changesRef.current += 1
      pickedByHandRef.current = !next.isLive
      setLocation(next)
      const saved = await persistLocation(next)
      setSavedLocations(saved)
      void reloadCityPrayer(next.supportedCity?.name ?? next.city)
    },
    [reloadCityPrayer],
  )

  /** Remembers where the name was looked up, or asks for another try when that failed. */
  const noteLookup = useCallback((pos: Location.LocationObject, named: boolean) => {
    lookedUpRef.current = named ? { lat: pos.coords.latitude, lng: pos.coords.longitude } : null
    retryRef.current = named ? { pos: null, tries: 0 } : { pos, tries: retryRef.current.tries }
    if (!named) setRetry((n) => n + 1)
  }, [])

  const locate = useCallback(async (coveredOnly: boolean): Promise<LocationResult> => {
    setLoading(true)
    try {
      const servicesEnabled = await Location.hasServicesEnabledAsync()
      if (!servicesEnabled) {
        // Keep saved city — don't block the home screen
        setLocation((prev) => ({ ...prev, isLive: false, error: undefined }))
        return { status: 'failed' }
      }

      let permission = await Location.getForegroundPermissionsAsync()
      if (permission.status !== 'granted') {
        permission = await Location.requestForegroundPermissionsAsync()
      }
      if (permission.status !== 'granted') {
        setLocation((prev) => ({ ...prev, isLive: false, error: undefined }))
        return { status: 'failed' }
      }

      const pos = (await readRecentPosition(1)) ?? (await readFreshPosition())
      if (!pos) {
        setLocation((prev) => ({ ...prev, isLive: false, error: undefined }))
        return { status: 'failed' }
      }

      const found = await placeAt(pos, coveredOnly)
      if ('uncovered' in found) return { status: 'uncovered', place: found.uncovered }
      noteLookup(pos, found.named)
      await applyLocation(withKnownArea(found, locationRef.current))
      return { status: 'ok' }
    } catch (e) {
      // Never surface raw "6000ms timeout exceeded" to the user
      setLocation((prev) => ({
        ...prev,
        isLive: false,
        error: isTimeoutError(e) ? undefined : e instanceof Error ? e.message : 'Location unavailable',
      }))
      return { status: 'failed' }
    } finally {
      setLoading(false)
    }
  }, [applyLocation, noteLookup])

  const refresh = useCallback(async () => (await locate(false)).status === 'ok', [locate])
  const locateCity = useCallback(() => locate(true), [locate])

  /** Moves to a position without a spinner or error. The current place stays if nothing better is found. */
  const moveTo = useCallback(async (pos: Location.LocationObject) => {
    // A city chosen by hand is not changed while the person is using it.
    if (pickedByHandRef.current) return
    const { latitude: lat, longitude: lng } = pos.coords
    const now = locationRef.current
    const lookedUp = lookedUpRef.current
    // While the name is still missing, even the same spot is looked up again.
    if (now.isLive && lookedUp && haversineKm(now.lat, now.lng, lat, lng) < SAME_SPOT_KM) return
    if (now.isLive && now.supportedCity && lookedUp && haversineKm(lookedUp.lat, lookedUp.lng, lat, lng) < SAME_AREA_KM) {
      setLocation((prev) => ({ ...prev, lat, lng }))
      return
    }

    const changes = changesRef.current
    const found = await placeAt(pos, true)
    if (changesRef.current !== changes) return
    outsideRef.current = 'uncovered' in found ? pos : null
    if ('uncovered' in found) return
    noteLookup(pos, found.named)
    const place = withKnownArea(found, locationRef.current)
    // In the same city only the distances change, so its prayer times are not loaded again.
    if (place.supportedCity?.id === locationRef.current.supportedCity?.id) setLocation(place)
    else await applyLocation(place)
  }, [applyLocation, noteLookup])

  const follow = useCallback(async (pos: Location.LocationObject | null) => {
    const queue = queueRef.current
    if (!pos || pos.timestamp < queue.newest) return
    queue.newest = pos.timestamp
    queue.next = pos
    if (queue.busy) return
    queue.busy = true
    try {
      while (queue.next) {
        const next: Location.LocationObject = queue.next
        queue.next = null
        await moveTo(next)
      }
    } catch {
      // Keep the current place
    } finally {
      queue.busy = false
    }
  }, [moveTo])

  // While the app is in front, the place follows the phone: at once when it opens or comes back, then with each move.
  useEffect(() => {
    if (!following) return
    let stopped = false
    let watch: Location.LocationSubscription | null = null
    const take = (pos: Location.LocationObject | null) => {
      if (stopped || !pos) return
      publishPosition(pos)
      void follow(pos)
    }
    void (async () => {
      let permission = await Location.getForegroundPermissionsAsync()
      // Ask once; someone who said no is not asked again each time the app opens.
      if (permission.status === 'undetermined') permission = await Location.requestForegroundPermissionsAsync()
      if (permission.status !== 'granted' || stopped) return

      take(await readRecentPosition(10))
      if (stopped) return
      void readFreshPosition().then(take)
      // Also brings the first fix when the check above gave up, e.g. indoors or with GPS just turned on.
      const options = { accuracy: Location.Accuracy.High, mayShowUserSettingsDialog: false, maximumAge: 0, ...WATCH }
      watch = await Location.watchPositionAsync(options, take)
      if (stopped) watch.remove()
    })().catch(() => {})
    return () => {
      stopped = true
      watch?.remove()
    }
  }, [following, follow])

  // Someone who stays in one place gets no new position, so a failed address lookup is tried again by itself.
  useEffect(() => {
    const waiting = retryRef.current
    if (!following || !waiting.pos) return
    const wait = NAME_RETRY_MS[waiting.tries]
    if (wait === undefined) return
    const timer = setTimeout(() => {
      const { pos } = waiting
      // The name has come in the meantime, perhaps for another place.
      if (!pos || retryRef.current !== waiting) return
      waiting.tries += 1
      void follow({ ...pos, timestamp: Math.max(pos.timestamp, queueRef.current.newest) })
    }, wait)
    return () => clearTimeout(timer)
  }, [retry, following, follow])

  // The saved place is not held up by the city list; a position outside the built-in cities is tried again with it.
  useEffect(() => {
    if (citiesLoading || !outsideRef.current) return
    const pos = outsideRef.current
    outsideRef.current = null
    void follow(pos)
  }, [citiesLoading, follow])

  useEffect(() => {
    const onChange = (state: AppStateStatus) => {
      if (state === 'background') {
        leftAtRef.current = Date.now()
        setInFront(false)
      }
      if (state !== 'active') return
      if (leftAtRef.current !== null && Date.now() - leftAtRef.current >= KEEP_PICK_MS) pickedByHandRef.current = false
      leftAtRef.current = null
      setInFront(true)
    }
    const sub = AppState.addEventListener('change', onChange)
    return () => sub.remove()
  }, [])

  useEffect(() => {
    setLocation((prev) => ({
      ...prev,
      supportedCity: resolveSupportedCity(prev.city, prev.region),
    }))
  }, [fromApi])

  const selectCity = useCallback(
    async (city: SupportedCity) => {
      await applyLocation(
        toUserLocation({
          lat: city.lat,
          lng: city.lng,
          city: city.name,
          region: city.name,
          country: city.country,
          isLive: false,
        }),
      )
    },
    [applyLocation],
  )

  const selectSavedLocation = useCallback(
    async (saved: SavedLocation) => {
      await applyLocation(
        toUserLocation({
          lat: saved.lat,
          lng: saved.lng,
          city: saved.city,
          region: saved.region,
          country: saved.country,
          isLive: false,
        }),
      )
    },
    [applyLocation],
  )

  const removeSavedLocation = useCallback(
    async (id: string) => {
      const deleted = savedLocations.find((item) => item.id === id)
      const next = await removeSavedLocationFromStorage(id)
      setSavedLocations(next)
      if (!deleted) return

      const currentSaved = buildSavedLocation({
        label: location.label,
        city: location.supportedCity?.name ?? location.city,
        region: location.supportedCity?.name ?? location.region,
        country: location.supportedCity?.country ?? location.country,
        lat: location.supportedCity?.lat ?? location.lat,
        lng: location.supportedCity?.lng ?? location.lng,
        supportedCityId: location.supportedCity?.id,
      })

      if (!isSameSavedLocation(deleted, currentSaved)) return

      if (next.length > 0) {
        const fallback = next[0]
        setLocation(
          toUserLocation({
            lat: fallback.lat,
            lng: fallback.lng,
            city: fallback.city,
            region: fallback.region,
            country: fallback.country,
            isLive: false,
          }),
        )
      } else {
        setLocation(defaultLocation)
      }
    },
    [savedLocations, location],
  )

  const searchAddress = useCallback(
    async (query: string): Promise<LocationResult> => {
      setLoading(true)
      try {
        const trimmed = query.trim()
        if (!trimmed) return { status: 'failed' }

        const digitsOnly = trimmed.replace(/\D/g, '')
        if (digitsOnly.length >= 3 && digitsOnly.length <= 6 && /^\d+$/.test(trimmed.replace(/\s/g, ''))) {
          const byPin = resolveCityByPincode(digitsOnly)
          if (byPin) {
            await applyLocation(
              toUserLocation({
                lat: byPin.lat,
                lng: byPin.lng,
                city: byPin.name,
                region: digitsOnly.length === 6 ? `PIN ${digitsOnly}` : byPin.name,
                country: byPin.country,
                isLive: false,
              }),
            )
            return { status: 'ok' }
          }
        }

        const needle = trimmed.toLowerCase()
        const catalogHit =
          getSupportedCities().find(
            (city) =>
              city.name.toLowerCase() === needle ||
              city.id.replace(/-/g, ' ') === needle ||
              city.aliases.some((alias) => alias === needle) ||
              (city.pinCodes || []).includes(digitsOnly),
          ) || resolveSupportedCity(trimmed, trimmed)

        if (catalogHit) {
          await applyLocation(
            toUserLocation({
              lat: catalogHit.lat,
              lng: catalogHit.lng,
              city: catalogHit.name,
              region: catalogHit.name,
              country: catalogHit.country,
              isLive: false,
            }),
          )
          return { status: 'ok' }
        }

        // Not one of our names or PINs: it may still be an area inside one of our cities.
        const candidates = [`${trimmed}, India`, trimmed]
        let hit: Location.LocationGeocodedLocation | null = null
        let geo: Location.LocationGeocodedAddress | undefined
        try {
          for (const candidate of candidates) {
            const results = await Location.geocodeAsync(candidate)
            if (results.length > 0) {
              hit = results[0]
              break
            }
          }
          if (hit) {
            ;[geo] = await Location.reverseGeocodeAsync({ latitude: hit.latitude, longitude: hit.longitude })
          }
        } catch {
          // The web has no geocoder, and a phone may be offline
        }
        if (!hit) return { status: 'uncovered', place: trimmed }

        const city = geo?.city || geo?.subregion || trimmed
        const region = geo?.district || geo?.subregion || city
        const country = geo?.country || LOCATION.country

        const next = toUserLocation({
          lat: hit.latitude,
          lng: hit.longitude,
          city,
          region,
          locality: localityOf(geo),
          country,
          isLive: false,
        })
        if (!next.supportedCity) return { status: 'uncovered', place: trimmed }
        await applyLocation(next)
        return { status: 'ok' }
      } catch {
        return { status: 'failed' }
      } finally {
        setLoading(false)
      }
    },
    [applyLocation],
  )

  const value = useMemo(
    () => ({
      location,
      savedLocations,
      loading,
      refresh,
      selectCity,
      selectSavedLocation,
      removeSavedLocation,
      locateCity,
      searchAddress,
    }),
    [location, savedLocations, loading, refresh, locateCity, selectCity, selectSavedLocation, removeSavedLocation, searchAddress],
  )

  return <LocationContext.Provider value={value}>{children}</LocationContext.Provider>
}

export function useLocation() {
  return useContext(LocationContext)
}
