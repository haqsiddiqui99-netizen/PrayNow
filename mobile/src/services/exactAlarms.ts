import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect, useState } from 'react'
import { Alert, Linking, PermissionsAndroid, Platform, type Permission } from 'react-native'

/**
 * From Android 12, alerts ring on the minute only when the app may set exact alarms. Otherwise Android
 * can deliver them many minutes late.
 * On Android 13 and later, builds with USE_EXACT_ALARM have this from install. Older builds, and Android 12,
 * depend on the "Alarms & reminders" setting. The app can't read that one, so it explains it and opens the page.
 */
async function needsExactAlarmAccess() {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 31) return false
  return !(await PermissionsAndroid.check('android.permission.USE_EXACT_ALARM' as Permission).catch(() => false))
}

/** True when the person has to allow on-time alarms themselves. */
export function useNeedsExactAlarmAccess() {
  const [needed, setNeeded] = useState(false)
  useEffect(() => {
    let active = true
    void needsExactAlarmAccess().then((value) => {
      if (active) setNeeded(value)
    })
    return () => {
      active = false
    }
  }, [])
  return needed
}

// v2: asked once more, now also of people whose alerts were already on.
const ASKED_KEY = 'praynow.exactAlarmsAsked.v2'
let openedAt = 0

/** When the setting was last opened from here. Alerts planned before it need planning again. */
export const exactAlarmsOpenedAt = () => openedAt

export async function openExactAlarmSettings() {
  openedAt = Date.now()
  try {
    await Linking.sendIntent('android.settings.REQUEST_SCHEDULE_EXACT_ALARM')
  } catch {
    await Linking.openSettings().catch(() => {})
  }
}

/** Shown once, when an alert is turned on or already is. */
export async function explainExactAlarmsOnce(text: { title: string; body: string; open: string; later: string }) {
  if (!(await needsExactAlarmAccess())) return
  if (await AsyncStorage.getItem(ASKED_KEY).catch(() => '1')) return
  await AsyncStorage.setItem(ASKED_KEY, '1').catch(() => {})
  Alert.alert(text.title, text.body, [
    { text: text.later, style: 'cancel' },
    { text: text.open, onPress: () => void openExactAlarmSettings() },
  ])
}
