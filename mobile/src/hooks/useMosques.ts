import AsyncStorage from '@react-native-async-storage/async-storage'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { mosqueBelongsToCity } from '@/src/constants/cities'
import { fetchMosques } from '@/src/services/api'
import { useRoadDistances } from '@/src/hooks/useRoadDistances'
import type { Mosque, MosqueTimings, PrayerName } from '@/src/types'
import { applyUserDistances } from '@/src/utils/geo'
import type { UserLocation } from '@/src/hooks/useLocation'

const CACHE_KEY = 'praynow.mosques.v1'

const PRAYERS: PrayerName[] = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']

/** Gives every prayer a slot. A time the mosque has not set stays empty, and the screens show a dash. */
function normalizeTimings(mosque: Mosque): Mosque {
  const timings = {} as MosqueTimings
  for (const prayer of PRAYERS) {
    const slot = mosque.timings?.[prayer]
    timings[prayer] = {
      start: slot?.start || '',
      azan: slot?.azan || '',
      jamat: slot?.jamat || '',
      end: slot?.end || '',
    }
  }
  return { ...mosque, timings, city: mosque.city || 'Delhi' }
}

function enrichList(list: Mosque[]): Mosque[] {
  return list.map(normalizeTimings)
}

/** The last list this phone loaded, without asking the server. */
export async function readCachedMosques(): Promise<Mosque[]> {
  try {
    const list: unknown = JSON.parse((await AsyncStorage.getItem(CACHE_KEY)) ?? '[]')
    return Array.isArray(list) ? enrichList(list as Mosque[]) : []
  } catch {
    return []
  }
}

export function useMosques(location: UserLocation) {
  const [loaded, setLoaded] = useState<Mosque[]>([])
  const [loading, setLoading] = useState(true)
  const [fromApi, setFromApi] = useState(false)
  // A failed refresh keeps the last list from the server and never shows sample mosques.
  const [failed, setFailed] = useState(false)

  // Set once a fresh response arrives, so a slow cache read can never overwrite newer data.
  const freshRef = useRef(false)

  // Show the last saved list straight away, then refresh from the server in the background.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const raw = await AsyncStorage.getItem(CACHE_KEY)
        if (!raw || cancelled || freshRef.current) return
        const cached = JSON.parse(raw) as Mosque[]
        if (Array.isArray(cached) && cached.length > 0) {
          setLoaded(enrichList(cached))
          setLoading(false)
        }
      } catch {
        // A missing or corrupt cache just means a normal first load.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const fresh = await fetchMosques()
      freshRef.current = true
      setLoaded(enrichList(fresh))
      AsyncStorage.setItem(CACHE_KEY, JSON.stringify(fresh)).catch(() => {})
      setFromApi(true)
      setFailed(false)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const roads = useRoadDistances(location.lat, location.lng)
  const allMosques = useMemo(
    () => applyUserDistances(loaded, location.lat, location.lng, roads),
    [loaded, location.lat, location.lng, roads],
  )

  const citySupported = location.supportedCity !== null

  const mosques = useMemo(() => {
    if (!location.supportedCity) return []
    return allMosques.filter((m) => mosqueBelongsToCity(m.city, location.supportedCity!))
  }, [allMosques, location.supportedCity])

  return {
    mosques,
    allMosques,
    loading,
    fromApi,
    failed: failed && loaded.length === 0,
    citySupported,
    supportedCity: location.supportedCity,
    detectedCity: location.city,
    reload: load,
  }
}
