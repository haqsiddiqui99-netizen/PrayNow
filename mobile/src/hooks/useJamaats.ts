import AsyncStorage from '@react-native-async-storage/async-storage'
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { Platform } from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { useLanguage } from '@/src/context/LanguageContext'
import { useLocation } from '@/src/hooks/useLocation'
import { useSharedNow } from '@/src/hooks/useSharedNow'
import { syncOneShotAlerts } from '@/src/services/localAlerts'
import type { Mosque, PrayerName } from '@/src/types'
import { jamaatsNow, REACH_MODES, todayAt, type Jamaat, type ReachMode } from '@/src/utils/jamaats'

const KEY = 'praynow.jamaats.v1'
/** All alerts of this group are replaced together, so there is never more than one. */
const GROUP = 'leave'

/** `at` is when the phone rings, `jamaat` the clock it is for. */
type Leave = { mosqueId: string; prayer: PrayerName; at: number; jamaat: string }
type Store = { mode: ReachMode; leave: Leave | null }

let store: Store = { mode: 'bike', leave: null }
let restored: Promise<void> | null = null
const listeners = new Set<() => void>()

function save(change: Partial<Store>) {
  store = { ...store, ...change }
  listeners.forEach((fn) => fn())
  void AsyncStorage.setItem(KEY, JSON.stringify(store)).catch(() => {})
}

function restore() {
  restored ??= AsyncStorage.getItem(KEY)
    .then((raw) => {
      const saved = raw ? (JSON.parse(raw) as Partial<Store>) : null
      if (!saved) return
      store = { mode: REACH_MODES.find((mode) => mode === saved.mode) ?? store.mode, leave: saved.leave ?? null }
      listeners.forEach((fn) => fn())
    })
    .catch(() => {})
}

const subscribe = (fn: () => void) => {
  listeners.add(fn)
  restore()
  return () => void listeners.delete(fn)
}
const snapshot = () => store

/** How the person travels, for places that only show it. */
export const useReachMode = () => useSyncExternalStore(subscribe, snapshot, snapshot).mode

const setMode = (mode: ReachMode) => save({ mode })

/** The jamaats people can go to now, how they travel, and the one reminder to leave. */
export function useJamaats(mosques: Mosque[], lookAhead = false) {
  const { t, prayerName, mosqueName, formatClock, digits } = useLanguage()
  const { location } = useLocation()
  const now = useSharedNow()
  const { mode, leave } = useSyncExternalStore(subscribe, snapshot, snapshot)
  // Without the phone's own place every distance would be from the middle of the city.
  const located = location.isLive
  const jamaats = useMemo(
    () => (located ? jamaatsNow(mosques, mode, now, lookAhead) : null),
    [located, mosques, mode, now, lookAhead],
  )

  const plan = useCallback(
    (row: Jamaat, prayer: PrayerName, juma: boolean, at: Date, ask: boolean) =>
      syncOneShotAlerts(
        GROUP,
        [
          {
            id: 'next',
            at,
            title: t('reach.leaveTitle', { mosque: mosqueName(row.mosque) }),
            body: digits(t('reach.leaveBody', { prayer: prayerName(juma ? 'Juma' : prayer), time: formatClock(row.time), min: row.travel })),
            mosqueId: row.mosque.id,
          },
        ],
        { askPermission: ask, limit: 1 },
      ),
    [t, mosqueName, digits, prayerName, formatClock],
  )

  const isSet = (row: Jamaat) =>
    leave !== null && jamaats !== null && leave.at > now.getTime() && leave.mosqueId === row.mosque.id && leave.prayer === jamaats.prayer

  const toggle = async (row: Jamaat) => {
    if (!jamaats) return
    if (isSet(row)) {
      save({ leave: null })
      await syncOneShotAlerts(GROUP, [])
      return
    }
    if (Platform.OS === 'web') return showToast(t('reach.phoneOnly'), 'phone-portrait-outline')
    const at = todayAt(row.leaveAt, now)
    const result = await plan(row, jamaats.prayer, jamaats.juma, at, true)
    if (result === 'denied') return showToast(t('home.allowNotifications'), 'notifications-off-outline')
    if (result !== 'scheduled') return
    save({ leave: { mosqueId: row.mosque.id, prayer: jamaats.prayer, at: at.getTime(), jamaat: row.time } })
    showToast(t('reach.set', { mosque: mosqueName(row.mosque) }), 'checkmark-circle')
  }

  // Someone who moves, travels another way or whose mosque changed its time gets the reminder at the new moment.
  useEffect(() => {
    if (!leave || !jamaats || leave.at <= now.getTime() || leave.prayer !== jamaats.prayer) return
    const row = jamaats.list.find((item) => item.mosque.id === leave.mosqueId)
    if (!row || row.state === 'missed') return
    const at = todayAt(row.leaveAt, now)
    if (at.getTime() === leave.at && row.time === leave.jamaat) return
    // Already time to go: ring in a moment, not never. Once is enough.
    const soonest = Date.now() + 5000
    if (at.getTime() <= soonest && leave.at <= soonest) return
    const ring = at.getTime() > soonest ? at : new Date(soonest)
    save({ leave: { ...leave, at: ring.getTime(), jamaat: row.time } })
    void plan(row, jamaats.prayer, jamaats.juma, ring, false).catch(() => {})
  }, [leave, jamaats, now, plan])

  return { jamaats, located, mode, setMode, isSet, toggle }
}
