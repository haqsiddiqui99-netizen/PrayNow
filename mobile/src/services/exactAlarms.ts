import AsyncStorage from '@react-native-async-storage/async-storage'
import { Alert, Linking, Platform } from 'react-native'

/**
 * From Android 12, alerts ring on the minute only when "Alarms & reminders" is allowed for the app.
 * New installs have it off, and Android may then deliver an alert many minutes late.
 * The app can't read this setting, so it explains it once and opens the right page.
 */
export const needsExactAlarmAccess = Platform.OS === 'android' && Number(Platform.Version) >= 31

const ASKED_KEY = 'praynow.exactAlarmsAsked.v1'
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

/** Shown once, after the first alert is turned on. */
export async function explainExactAlarmsOnce(text: { title: string; body: string; open: string; later: string }) {
  if (!needsExactAlarmAccess) return
  if (await AsyncStorage.getItem(ASKED_KEY).catch(() => '1')) return
  await AsyncStorage.setItem(ASKED_KEY, '1').catch(() => {})
  Alert.alert(text.title, text.body, [
    { text: text.later, style: 'cancel' },
    { text: text.open, onPress: () => void openExactAlarmSettings() },
  ])
}
