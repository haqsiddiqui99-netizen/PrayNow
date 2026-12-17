import AsyncStorage from '@react-native-async-storage/async-storage'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { CITY_RADIUS_KM } from '@/src/constants/mosqueRadius'
import { TextLanguageContext } from '@/src/context/ThemeContext'
import { localizePlaceName } from '@/src/i18n/placeNames'
import { refreshPrayerWidget } from '@/src/widget/syncPrayerWidget'
import { localizeDigits } from '@/src/i18n/digits'
import {
  facilityTranslationKey,
  isLanguageCode,
  translations,
  LANGUAGES,
  type LanguageCode,
  type TranslationKey,
} from '@/src/i18n/translations'
import type { Mosque } from '@/src/types'

type MosqueNameFields = Pick<Mosque, 'name' | 'nameHi' | 'nameUr' | 'nameAr'>
type MosqueAddressFields = Pick<Mosque, 'address' | 'addressHi' | 'addressUr' | 'addressAr'>

function storedTranslation(
  language: LanguageCode,
  english: string,
  hi?: string,
  ur?: string,
  ar?: string,
) {
  if (language === 'en') return english || ''
  const stored =
    language === 'hi' ? hi : language === 'ur' ? ur : language === 'ar' ? ar : ''
  if (stored?.trim()) return stored.trim()
  return localizePlaceName(english, language)
}

const STORAGE_KEY = 'praynow.language'

/** Spellings used elsewhere in the app that map onto a `prayer.*` key. */
const PRAYER_ALIASES: Record<string, string> = {
  zohr: 'dhuhr',
  zuhr: 'dhuhr',
  jumma: 'juma',
  jummah: 'juma',
  duha: 'chasht',
}

type TranslateVars = Record<string, string | number>

export type Translate = (key: TranslationKey, vars?: TranslateVars) => string

interface LanguageContextValue {
  language: LanguageCode
  isRTL: boolean
  setLanguage: (code: LanguageCode) => void
  t: Translate
  /** Localised prayer or nafl name; unknown names pass through unchanged. */
  prayerName: (name: string) => string
  /** Localised amenity label; unknown facilities pass through unchanged. */
  facilityName: (facility: string) => string
  /**
   * Mosque name, area or address rendered in the active script. These are
   * database values, so they are transliterated rather than looked up.
   */
  placeName: (text: string | null | undefined) => string
  /** Prefer stored name_hi/ur/ar, else fall back to placeName(english). */
  mosqueName: (mosque: MosqueNameFields | null | undefined) => string
  /** Prefer stored address_hi/ur/ar, else fall back to placeName(english). */
  mosqueAddress: (mosque: MosqueAddressFields | null | undefined) => string
  /** Compact span such as "1h 38m" in the active language. */
  formatDuration: (totalMinutes: number) => string
  /** Live span down to the second, such as "1h 38m 04s". */
  formatCountdown: (totalSeconds: number) => string
  /** Distance with a localised unit, e.g. "3.5 km" / "3.5 किमी". */
  formatDistance: (km: number) => string
  /** Radius chip / scope label, where the city sentinel reads as "City". */
  formatRadius: (km: number) => string
  /** A clock such as "8:45 PM" with localised digits and AM/PM. */
  formatClock: (clock: string) => string
  /** Western digits rewritten for the active language. English stays 0–9. */
  digits: (value: string | number) => string
}

const LanguageContext = createContext<LanguageContextValue | null>(null)

function interpolate(template: string, vars?: TranslateVars) {
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  )
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<LanguageCode>('en')

  useEffect(() => {
    let active = true
    void AsyncStorage.getItem(STORAGE_KEY).then((stored) => {
      if (active && isLanguageCode(stored)) setLanguageState(stored)
    })
    return () => {
      active = false
    }
  }, [])

  const setLanguage = useCallback((code: LanguageCode) => {
    setLanguageState(code)
    void AsyncStorage.setItem(STORAGE_KEY, code).then(refreshPrayerWidget)
  }, [])

  const t = useCallback<Translate>(
    (key, vars) =>
      localizeDigits(interpolate(translations[language][key] ?? translations.en[key], vars), language),
    [language],
  )

  const digits = useCallback(
    (value: string | number) => localizeDigits(value, language),
    [language],
  )

  const prayerName = useCallback(
    (name: string) => {
      const normalized = name.trim().toLowerCase()
      const canonical = PRAYER_ALIASES[normalized] ?? normalized
      const key = `prayer.${canonical}` as TranslationKey
      return key in translations.en ? t(key) : name
    },
    [t],
  )

  const facilityName = useCallback(
    (facility: string) => {
      const key = facilityTranslationKey(facility)
      return key ? t(key) : facility
    },
    [t],
  )

  const placeName = useCallback(
    (text: string | null | undefined) => localizePlaceName(text, language),
    [language],
  )

  const mosqueName = useCallback(
    (mosque: MosqueNameFields | null | undefined) =>
      storedTranslation(language, mosque?.name || '', mosque?.nameHi, mosque?.nameUr, mosque?.nameAr),
    [language],
  )

  const mosqueAddress = useCallback(
    (mosque: MosqueAddressFields | null | undefined) =>
      storedTranslation(
        language,
        mosque?.address || '',
        mosque?.addressHi,
        mosque?.addressUr,
        mosque?.addressAr,
      ),
    [language],
  )

  const formatDistance = useCallback(
    (km: number) =>
      digits(km < 1 ? `${Math.round(km * 1000)} ${t('units.m')}` : `${km} ${t('units.km')}`),
    [t, digits],
  )

  const formatRadius = useCallback(
    (km: number) => (km >= CITY_RADIUS_KM ? t('radius.city') : formatDistance(km)),
    [t, formatDistance],
  )

  const formatDuration = useCallback(
    (totalMinutes: number) => {
      if (totalMinutes <= 0) return t('duration.now')
      const hrs = Math.floor(totalMinutes / 60)
      const mins = totalMinutes % 60
      if (hrs > 0 && mins > 0) return t('duration.hm', { hrs, mins })
      if (hrs > 0) return t('duration.h', { hrs })
      return t('duration.m', { mins })
    },
    [t],
  )

  const formatCountdown = useCallback(
    (totalSeconds: number) => {
      if (totalSeconds <= 0) return t('duration.now')
      const hrs = Math.floor(totalSeconds / 3600)
      const mins = Math.floor((totalSeconds % 3600) / 60)
      const secs = totalSeconds % 60
      // Seconds are padded so the value keeps a steady width as it ticks.
      const padded = String(secs).padStart(2, '0')
      if (hrs > 0) return t('duration.hms', { hrs, mins, secs: padded })
      if (mins > 0) return t('duration.ms', { mins, secs: padded })
      return t('duration.s', { secs })
    },
    [t],
  )

  const formatClock = useCallback(
    (clock: string) => {
      const match = clock.trim().match(/^(.*?)\s*(AM|PM)$/i)
      if (!match) return digits(clock)
      return `${digits(match[1])} ${match[2].toUpperCase() === 'PM' ? t('time.pm') : t('time.am')}`
    },
    [t, digits],
  )

  const isRTL = LANGUAGES.find((lang) => lang.code === language)?.rtl ?? false

  const value = useMemo(
    () => ({
      language,
      isRTL,
      setLanguage,
      t,
      prayerName,
      facilityName,
      placeName,
      mosqueName,
      mosqueAddress,
      formatDuration,
      formatCountdown,
      formatDistance,
      formatRadius,
      formatClock,
      digits,
    }),
    [
      language,
      isRTL,
      setLanguage,
      t,
      prayerName,
      facilityName,
      placeName,
      mosqueName,
      mosqueAddress,
      formatDuration,
      formatCountdown,
      formatDistance,
      formatRadius,
      formatClock,
      digits,
    ],
  )

  return (
    <LanguageContext.Provider value={value}>
      <TextLanguageContext.Provider value={language}>{children}</TextLanguageContext.Provider>
    </LanguageContext.Provider>
  )
}

export function useLanguage() {
  const ctx = useContext(LanguageContext)
  if (!ctx) throw new Error('useLanguage must be used within LanguageProvider')
  return ctx
}
