import AsyncStorage from '@react-native-async-storage/async-storage'
import { Platform } from 'react-native'
import { exactAlarmsOpenedAt } from '@/src/services/exactAlarms'
import { syncOneShotAlerts, type AlertSyncResult, type OneShotAlert } from '@/src/services/localAlerts'
import type { FastAlert, FastDays } from '@/src/utils/fastDays'

/** Sehri and iftar alerts, planned ahead for the days someone fasts and again whenever the app is used. */

const LEAD_KEYS: Record<FastAlert, string> = { sehri: 'praynow.sehriLead.v1', iftar: 'praynow.iftarLead.v1' }
const DAYS_KEY = 'praynow.fastDays.v1'
export const DEFAULT_LEADS: Record<FastAlert, number[]> = { sehri: [30], iftar: [0] }
export const MAX_LEAD = 180

/** How many days are planned. iOS keeps at most 64 alerts for the whole app. */
export const FAST_SPAN = 30
const LIMIT = Platform.OS === 'ios' ? 14 : 150

/** Minutes before sehri ends, or before iftar, that alerts ring, longest first. 0 rings when sehri is over, or at iftar. */
export async function loadLeads(which: FastAlert): Promise<number[]> {
  try {
    const saved: unknown = JSON.parse((await AsyncStorage.getItem(LEAD_KEYS[which])) ?? 'null')
    // One number was saved before several could be chosen.
    const list = (Array.isArray(saved) ? saved : [saved]).filter(
      (minutes): minutes is number => typeof minutes === 'number' && minutes >= 0 && minutes <= MAX_LEAD,
    )
    return list.length ? list : DEFAULT_LEADS[which]
  } catch {
    return DEFAULT_LEADS[which]
  }
}

/** The chosen fasting days, or null when they were never chosen. */
export async function loadFastDays(): Promise<FastDays | null> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(DAYS_KEY)) ?? 'null') as Partial<FastDays> | null
    if (!saved) return null
    return {
      every: saved.every === true,
      weekdays: Array.isArray(saved.weekdays) ? saved.weekdays.filter((day) => day >= 0 && day <= 6) : [],
    }
  } catch {
    return null
  }
}

export async function saveFastChoice(which: FastAlert, leads: number[], days: FastDays) {
  await Promise.all([
    AsyncStorage.setItem(LEAD_KEYS[which], JSON.stringify(leads)),
    AsyncStorage.setItem(DAYS_KEY, JSON.stringify(days)),
  ]).catch(() => {})
}

let planned = ''

/** Replaces the planned alerts. Nothing is touched when the same ones are already planned. */
export async function syncFastAlerts(alerts: OneShotAlert[], askPermission = false): Promise<AlertSyncResult | 'same'> {
  // Alarms set before "Alarms & reminders" was allowed may ring late, so they are planned again after it.
  const plan = JSON.stringify([alerts, exactAlarmsOpenedAt()])
  if (!askPermission && plan === planned) return 'same'
  planned = plan
  const result = await syncOneShotAlerts('fast', alerts, { askPermission, limit: LIMIT })
  if (result === 'denied') planned = ''
  return result
}
