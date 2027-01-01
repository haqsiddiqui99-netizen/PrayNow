import AsyncStorage from '@react-native-async-storage/async-storage'
import { useSyncExternalStore } from 'react'
import { Platform } from 'react-native'
import { showToast } from '@/src/components/AppToast'
import type { Translate } from '@/src/context/LanguageContext'
import { exactAlarmsOpenedAt, explainExactAlarmsOnce } from '@/src/services/exactAlarms'
import { askForAlerts, dismissAlerts, setAlertButtons, syncOneShotAlerts, type OneShotAlert } from '@/src/services/localAlerts'
import { LEADS, NO_PAUSE, type Again, type Pause } from '@/src/utils/lastCall'

/** Also the group and the type of these alerts. */
export const LAST_CALL = 'last_call'
export const PLAN_DAYS = 7
/** iOS keeps at most 64 alerts for the whole app. */
const LIMIT = Platform.OS === 'ios' ? 10 : 40

type Saved = {
  /** The reminder before a prayer's time ends. */
  on: boolean
  lead: number
  /** The check of the day's prayers at night. */
  check: boolean
  again: Again | null
  pause: Pause
  /** The last day that was checked. */
  checked: string
  offered: boolean
}

const KEY = 'praynow.lastCall.v1'
const START: Saved = { on: false, lead: 30, check: true, again: null, pause: NO_PAUSE, checked: '', offered: false }

let saved = START
let restored: Promise<void> | null = null
let ready = false
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((fn) => fn())

const restore = () =>
  (restored ??= AsyncStorage.getItem(KEY)
    .then((raw) => {
      const found = raw ? (JSON.parse(raw) as Partial<Saved>) : {}
      saved = { ...START, ...found }
      if (!LEADS.includes(saved.lead)) saved.lead = START.lead
      if (!Array.isArray(saved.pause?.ranges)) saved.pause = NO_PAUSE
    })
    .catch(() => {})
    .then(() => {
      ready = true
      tell()
    }))

export async function loadLastCall(): Promise<Saved> {
  await restore()
  return saved
}

export async function saveLastCall(change: Partial<Saved>) {
  await restore()
  saved = { ...saved, ...change }
  tell()
  await AsyncStorage.setItem(KEY, JSON.stringify(saved)).catch(() => {})
}

const subscribe = (fn: () => void) => {
  listeners.add(fn)
  void restore()
  return () => void listeners.delete(fn)
}
const snapshot = () => (ready ? saved : null)

/** Null until it was read. */
export const useLastCall = () => useSyncExternalStore(subscribe, snapshot, snapshot)

/** Turns the reminder on, if the phone may show notifications. */
export async function turnOnLastCall(t: Translate) {
  if (!(await askForAlerts())) {
    showToast(t('last.denied'), 'notifications-off-outline')
    return
  }
  await saveLastCall({ on: true, offered: true })
  showToast(t('last.on'), 'alarm-outline')
  void explainExactAlarmsOnce({
    title: t('reminder.exactTitle'),
    body: t('reminder.exactBody'),
    open: t('reminder.exactOpen'),
    later: t('reminder.exactLater'),
  })
}

/** True once: after the first "Done", to offer the reminder. */
export async function shouldOfferLastCall() {
  const { on, offered } = await loadLastCall()
  if (on || offered || Platform.OS === 'web') return false
  await saveLastCall({ offered: true })
  return true
}

let planned = ''

/** Replaces the planned reminders, and clears away the shown ones in `done`. Nothing is touched when the same ones are planned already. */
export async function syncLastCalls(alerts: OneShotAlert[], buttons: { done: string; again: string }, done: (id: string) => boolean) {
  await dismissAlerts(LAST_CALL, done)
  const plan = JSON.stringify([alerts, buttons, exactAlarmsOpenedAt()])
  if (plan === planned) return
  planned = plan
  if (alerts.length) {
    // Both open the app: without that, nothing would happen while the app is closed.
    await setAlertButtons(LAST_CALL, [
      { id: 'done', title: buttons.done },
      { id: 'again', title: buttons.again },
    ])
  }
  const result = await syncOneShotAlerts(LAST_CALL, alerts, { limit: LIMIT })
  if (result === 'denied') planned = ''
}
