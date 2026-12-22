import { router } from 'expo-router'
import { useCallback, useEffect, useRef } from 'react'
import { AppState, Platform } from 'react-native'
import { useLanguage } from '@/src/context/LanguageContext'
import { exactAlarmsOpenedAt } from '@/src/services/exactAlarms'
import { HARAMAIN_ALERTS, syncHaramainAlerts, type HaramainAlertText } from '@/src/services/haramainAlerts'
import { listenForPushOpens } from '@/src/services/pushNotifications'

/** Alerts are planned a week ahead, so there is no need to plan them again on every return to the app. */
const SYNC_AGAIN_MS = 6 * 60 * 60_000

/** The words of an alert, in the app's language. */
export function useHaramainAlertText(): HaramainAlertText {
  const { t, prayerName } = useLanguage()
  return useCallback(
    (key, prayer) => ({
      title: t(key === 'makkah' ? 'feed.makkahAlert' : 'feed.madinahAlert', { prayer: prayerName(prayer) }),
      body: t('feed.haramainAlertBody', { name: t(key === 'makkah' ? 'feed.makkahName' : 'feed.madinahName') }),
    }),
    [t, prayerName],
  )
}

/** Keeps the Haramain alerts planned, and opens the Azan tab when one is tapped. Shows nothing. */
export function HaramainAlertSync() {
  const text = useHaramainAlertText()
  const syncedAt = useRef(0)

  useEffect(() => {
    if (Platform.OS === 'web') return
    const sync = () => {
      syncedAt.current = Date.now()
      void syncHaramainAlerts(text).catch(() => {})
    }
    sync()
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return
      if (Date.now() - syncedAt.current > SYNC_AGAIN_MS || exactAlarmsOpenedAt() > syncedAt.current) sync()
    })
    return () => sub.remove()
  }, [text])

  // These alerts work without signing in, so they can't rely on the inbox to open them.
  useEffect(
    () =>
      listenForPushOpens(
        () => router.navigate('/(tabs)/live-azan'),
        (opened) => opened.data.group === HARAMAIN_ALERTS,
      ),
    [],
  )
  return null
}
