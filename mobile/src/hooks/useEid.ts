import AsyncStorage from '@react-native-async-storage/async-storage'
import { useCallback, useEffect, useState } from 'react'
import { AppState } from 'react-native'
import type { TranslationKey } from '@/src/i18n/translations'
import { useLanguage } from '@/src/context/LanguageContext'
import { localeOf } from '@/src/hooks/useMosqueEvents'
import { useSharedNow } from '@/src/hooks/useSharedNow'
import { fetchEid, type Eid, type EidNow } from '@/src/services/eid'
import { daysUntil } from '@/src/utils/hijriCalendar'
import { dayOf, setRamadanDates } from '@/src/utils/ramadanDates'

const CACHE_KEY = 'praynow.moonDates.v1'
const MAX_AGE_MS = 2 * 60 * 1000

let cache: { at: number; data: EidNow | null } = { at: 0, data: null }
let inflight: Promise<void> | null = null
const listeners = new Set<(data: EidNow | null) => void>()

function show(data: EidNow, at: number) {
  cache = { at, data }
  setRamadanDates(data.ramadan ?? null)
  listeners.forEach((fn) => fn(cache.data))
}

/** Shows an answer the server just gave, everywhere at once, and keeps it for when there is no internet. */
export function publishEid({ eid, next, mosques, ramadan, boards }: EidNow) {
  const data = { eid, next, mosques, ramadan, boards }
  show(data, Date.now())
  void AsyncStorage.setItem(CACHE_KEY, JSON.stringify(data)).catch(() => {})
}

let restored = false
/** The last answer from before, until the server gives a new one. */
async function restoreEid() {
  if (restored) return
  restored = true
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(CACHE_KEY)) ?? 'null') as EidNow | null
    if (saved && !cache.data) show(saved, 0)
  } catch {
    // Nothing saved yet, or it can't be read.
  }
}

export async function refreshEid(force = false): Promise<void> {
  if (!force && Date.now() - cache.at < MAX_AGE_MS) return
  if (inflight) return inflight
  const asked = Date.now()
  inflight = fetchEid()
    // Something saved while this was loading is newer.
    .then((data) => {
      if (cache.at <= asked) publishEid(data)
    })
    .catch(() => {})
    .finally(() => {
      inflight = null
    })
  return inflight
}

/** The Eid to show now, and each mosque's times for it. `data` is null until the first answer. */
export function useEid() {
  const [data, setData] = useState(cache.data)
  useEffect(() => {
    listeners.add(setData)
    setData(cache.data)
    void restoreEid()
    void refreshEid()
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshEid()
    })
    return () => {
      listeners.delete(setData)
      sub.remove()
    }
  }, [])
  // An app left open past midnight stops showing it by itself.
  const eid = data?.eid && daysUntil(dayOf(data.eid.date)) >= 0 ? data.eid : null
  return { data, eid, times: eid && data ? data.mosques : [] }
}

/** Changes whenever the dates of Ramadan do, for effects that use `ramadanDayOf` and the like. */
export function useRamadanStamp(): string {
  const { data } = useEid()
  return JSON.stringify(data?.ramadan ?? null)
}

export const EID_KIND = { fitr: 'event.fitr', adha: 'event.adha' } as const satisfies Record<Eid['kind'], TranslationKey>

/** "Tomorrow, Wed 10 March" in the app language. */
export function useEidDay() {
  const { t, language, digits } = useLanguage()
  return useCallback(
    (when: string | Date) => {
      const date = typeof when === 'string' ? dayOf(when) : when
      const left = daysUntil(date)
      const day = date.toLocaleDateString(localeOf(language), { weekday: 'short', day: 'numeric', month: 'long' })
      return digits(left === 0 ? `${t('cal.today')}, ${day}` : left === 1 ? `${t('cal.tomorrow')}, ${day}` : day)
    },
    [t, language, digits],
  )
}

/** Minutes from midnight for "7:00 AM". */
export function jamatMinutes(clock: string): number {
  const m = clock.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
  if (!m) return 0
  return (Number(m[1]) % 12) * 60 + Number(m[2]) + (m[3].toUpperCase() === 'PM' ? 720 : 0)
}

/** Minutes from midnight now, on Eid day only; -1 on the days before, when no jamat has passed. */
export function useEidMinute(eid: Eid | null): number {
  const now = useSharedNow()
  if (!eid || daysUntil(dayOf(eid.date)) !== 0) return -1
  const at = new Date(now)
  return at.getHours() * 60 + at.getMinutes()
}
