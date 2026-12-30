import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AppState } from 'react-native'
import {
  DEFAULT_CITY_PRAYER_CONFIG,
  getCityPrayerConfig,
  mapApiCitySettings,
  setCityPrayerConfig,
  type CityPrayerConfig,
} from '@/src/config/cityPrayerConfig'
import {
  SUPPORTED_CITIES,
  setRuntimeSupportedCities,
  type SupportedCity,
} from '@/src/constants/cities'
import { fetchCitySettings, fetchSupportedCities, isApiAvailable, localDateYmd } from '@/src/services/api'
import { refreshPrayerWidget, syncPrayerWidget } from '@/src/widget/syncPrayerWidget'

type CityPrayerContextValue = {
  config: CityPrayerConfig
  loading: boolean
  fromApi: boolean
  /** Reload prayer windows for a city (defaults to the last city this provider loaded). */
  reload: (city?: string) => Promise<void>
}

const CityPrayerContext = createContext<CityPrayerContextValue>({
  config: DEFAULT_CITY_PRAYER_CONFIG,
  loading: true,
  fromApi: false,
  reload: async () => {},
})

export function CityPrayerProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<CityPrayerConfig>(getCityPrayerConfig())
  const [loading, setLoading] = useState(true)
  const [fromApi, setFromApi] = useState(false)
  const cityRef = useRef(config.city)
  /** Goes up with every load, so a slow answer for the previous city never replaces the new one. */
  const loadsRef = useRef(0)

  const reload = useCallback(async (city?: string) => {
    const target = (city || cityRef.current || DEFAULT_CITY_PRAYER_CONFIG.city).trim()
    cityRef.current = target
    const load = ++loadsRef.current
    setLoading(true)
    try {
      const [data, cities] = await Promise.all([
        fetchCitySettings(target, localDateYmd()),
        fetchSupportedCities(),
      ])
      if (load !== loadsRef.current) return
      const mapped = mapApiCitySettings(data)
      setCityPrayerConfig(mapped)
      setConfig(mapped)
      cityRef.current = mapped.city || target
      void syncPrayerWidget(mapped.city)
      const fromApiCities = cities.map((item): SupportedCity => {
        const staticHit = SUPPORTED_CITIES.find((c) => c.id === item.id || c.name === item.name)
        return {
          id: item.id,
          name: item.name,
          country: item.country,
          lat: Number(item.lat) || staticHit?.lat || mapped.lat,
          lng: Number(item.lng) || staticHit?.lng || mapped.lng,
          aliases: [
            ...(item.aliases || []),
            item.id.replace(/-/g, ' '),
            item.name.toLowerCase(),
          ],
          pinCodes: item.pinCodes?.length ? item.pinCodes : staticHit?.pinCodes || [],
          pinPrefixes: item.pinPrefixes?.length ? item.pinPrefixes : staticHit?.pinPrefixes || [],
        }
      })
      // Keep static Tier-1 cities even if API omits some (e.g. no mosques yet).
      const byId = new Map<string, SupportedCity>()
      for (const c of fromApiCities) byId.set(c.id, c)
      for (const c of SUPPORTED_CITIES) {
        if (!byId.has(c.id)) byId.set(c.id, c)
      }
      setRuntimeSupportedCities([...byId.values()])
      setFromApi(await isApiAvailable())
    } catch {
      if (load !== loadsRef.current) return
      setCityPrayerConfig(DEFAULT_CITY_PRAYER_CONFIG)
      setConfig(DEFAULT_CITY_PRAYER_CONFIG)
      setRuntimeSupportedCities([])
      setFromApi(false)
    } finally {
      if (load === loadsRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  // At local midnight the calendar day changes — refresh so Maghrib/sunrise stay in sync.
  useEffect(() => {
    const id = setInterval(() => {
      const today = localDateYmd()
      if (config.date && config.date !== today) void reload(cityRef.current)
    }, 60_000)
    return () => clearInterval(id)
  }, [config.date, reload])

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') void refreshPrayerWidget()
      if (state === 'active') void reload(cityRef.current)
    })
    return () => sub.remove()
  }, [reload])

  const value = useMemo(
    () => ({ config, loading, fromApi, reload }),
    [config, loading, fromApi, reload],
  )

  return <CityPrayerContext.Provider value={value}>{children}</CityPrayerContext.Provider>
}

export function useCityPrayer() {
  return useContext(CityPrayerContext)
}
