import { router } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { AppState, Platform } from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { useCityPrayer } from '@/src/context/CityPrayerContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { LAST_CALL, PLAN_DAYS, loadLastCall, saveLastCall, syncLastCalls, useLastCall } from '@/src/services/lastCall'
import { dismissAlert } from '@/src/services/localAlerts'
import { isPrayed, listenForTracker, loadTracker, markPrayed } from '@/src/services/prayerTracker'
import { askForQaza } from '@/src/services/qazaAsk'
import { listenForPushOpens, type ArrivedNotification } from '@/src/services/pushNotifications'
import { AGAIN_MIN, askAgainAt, planLastCalls, readId } from '@/src/utils/lastCall'
import { formatMinutesAsTime } from '@/src/utils/prayerSchedule'

/** Keeps "Did you pray Asr?" planned for the prayers that are not marked, and does what its buttons say. Shows nothing. */
export function LastCallSync() {
  const { config, loading } = useCityPrayer()
  const { t, prayerName, formatClock } = useLanguage()
  const settings = useLastCall()
  /** Goes up when the plan may have changed. */
  const [turn, setTurn] = useState(0)

  useEffect(() => {
    if (Platform.OS === 'web') return
    const again = () => setTurn((n) => n + 1)
    const stop = listenForTracker(again)
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') again()
    })
    return () => {
      stop()
      sub.remove()
    }
  }, [])

  useEffect(() => {
    if (Platform.OS === 'web' || loading || !settings) return
    void loadTracker()
      .then((store) => {
        const calls = settings.on ? planLastCalls(new Date(), config, { ...settings, store, days: PLAN_DAYS }) : []
        return syncLastCalls(
          calls.map(({ id, prayer, juma, at, end }) => ({
            id,
            at,
            // Once its jamaats are over, Juma is made up by Dhuhr.
            title: t('last.title', { prayer: juma ? `${prayerName('Juma')} / ${prayerName('Dhuhr')}` : prayerName(prayer) }),
            body: prayer === 'Isha' ? t('last.isha') : t('last.body', { time: formatClock(end) }),
            type: LAST_CALL,
            buttons: LAST_CALL,
          })),
          { done: t('last.done'), again: t('last.again', { n: AGAIN_MIN }) },
          (id) => {
            const asked = readId(id)
            return asked !== null && isPrayed(store, asked.prayer, asked.day)
          },
        )
      })
      .catch(() => {})
  }, [turn, config, loading, settings, t, prayerName, formatClock])

  const act = async (opened: ArrivedNotification) => {
    const id = String(opened.data.id ?? '')
    const asked = readId(id)
    if (!asked) return
    void dismissAlert(opened.id)
    if (opened.action === 'done') {
      await markPrayed(asked.prayer, asked.day)
      if (!(await askForQaza())) showToast(t('track.marked', { name: prayerName(asked.prayer) }), 'checkmark-circle')
    } else if (opened.action === 'again') {
      await loadLastCall()
      const at = askAgainAt(id, new Date(), config)
      if (!at) {
        showToast(t('last.nearlyOver'), 'alarm-outline')
        return
      }
      await saveLastCall({ again: { id, at: at.getTime() } })
      showToast(t('last.willAsk', { time: formatClock(formatMinutesAsTime(at.getHours() * 60 + at.getMinutes())) }), 'alarm-outline')
    } else {
      router.navigate('/tracker')
    }
  }
  const actRef = useRef(act)
  actRef.current = act
  // These work without signing in, so they can't rely on the inbox to open them.
  useEffect(
    () =>
      listenForPushOpens(
        (opened) => void actRef.current(opened),
        (opened) => opened.data.group === LAST_CALL,
      ),
    [],
  )
  return null
}
