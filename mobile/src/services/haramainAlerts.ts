import AsyncStorage from '@react-native-async-storage/async-storage'
import { useSyncExternalStore } from 'react'
import { Platform } from 'react-native'
import { syncOneShotAlerts, type AlertSyncResult, type OneShotAlert } from '@/src/services/localAlerts'
import { HARAMAIN, haramainAzans, type HaramainAzan, type HaramainKey } from '@/src/utils/haramainTimes'

/** The phone's own azan alerts for Makkah and Madinah. Off until the bell is tapped; no account needed. */
export const HARAMAIN_ALERTS = 'haramain'

const STORAGE_KEY = 'praynow.haramainAlerts.v1'
/** Planned this far ahead, and again whenever the app is used. */
const DAYS = 7
/** iOS keeps at most 64 alerts for the whole app. */
const LIMIT = Platform.OS === 'ios' ? 10 : DAYS * 5 * HARAMAIN.length

export type HaramainAlertText = (key: HaramainKey, prayer: HaramainAzan['prayer']) => { title: string; body: string }

let on: readonly HaramainKey[] = []
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()

function setOn(next: readonly HaramainKey[]) {
  on = next
  listeners.forEach((cb) => cb())
}

function load() {
  loading ??= AsyncStorage.getItem(STORAGE_KEY)
    .then((raw) => {
      const saved: unknown = raw ? JSON.parse(raw) : []
      if (Array.isArray(saved)) setOn(HARAMAIN.map((place) => place.key).filter((key) => saved.includes(key)))
    })
    .catch(() => {})
  return loading
}

function plan(keys: readonly HaramainKey[], text: HaramainAlertText, askPermission: boolean): Promise<AlertSyncResult> {
  const now = new Date()
  const alerts = HARAMAIN.filter((place) => keys.includes(place.key)).flatMap((place) =>
    haramainAzans(place, now, DAYS).map(
      (azan): OneShotAlert => ({
        id: `${place.key}-${azan.at.getTime()}`,
        at: azan.at,
        ...text(place.key, azan.prayer),
      }),
    ),
  )
  return syncOneShotAlerts(HARAMAIN_ALERTS, alerts, { askPermission, limit: LIMIT })
}

/** Plans the coming days again with the saved choice. */
export async function syncHaramainAlerts(text: HaramainAlertText) {
  await load()
  await plan(on, text, false)
}

/** Turns one bell on or off. It stays off when the phone doesn't allow notifications. */
export async function setHaramainAlert(key: HaramainKey, enabled: boolean, text: HaramainAlertText): Promise<AlertSyncResult> {
  await load()
  const next = enabled ? [...on.filter((item) => item !== key), key] : on.filter((item) => item !== key)
  const result = await plan(next, text, enabled)
  if (enabled && result !== 'scheduled') return result
  setOn(next)
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {})
  return result
}

function subscribe(cb: () => void) {
  listeners.add(cb)
  void load()
  return () => {
    listeners.delete(cb)
  }
}

export function useHaramainAlerts(): readonly HaramainKey[] {
  return useSyncExternalStore(subscribe, () => on, () => on)
}
