import { Ionicons } from '@expo/vector-icons'
import { useEffect, useRef, useState } from 'react'
import { Modal, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { showToast } from '@/src/components/AppToast'
import { paperColors } from '@/src/constants/theme'
import { useCityPrayer } from '@/src/context/CityPrayerContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { useSharedNow } from '@/src/hooks/useSharedNow'
import { adjustQaza } from '@/src/services/prayerTracker'
import { loadPlan } from '@/src/services/qazaAsk'
import { perDay, qazaWaitsUntil } from '@/src/utils/qazaPlan'

type Plan = NonNullable<Awaited<ReturnType<typeof loadPlan>>>

/** "Pray 1 qaza Dhuhr?", after a prayer was marked as done. */
export function QazaAsk({ onClose }: { onClose: () => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const insets = useSafeAreaInsets()
  const { t, prayerName, digits, formatClock } = useLanguage()
  const { config } = useCityPrayer()
  const now = useSharedNow()
  const [found, setFound] = useState<Plan | null>(null)
  const [count, setCount] = useState(0)
  const busy = useRef(false)
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    let stopped = false
    void loadPlan().then((plan) => {
      if (stopped) return
      if (plan?.next) setFound(plan)
      else close.current()
    })
    return () => {
      stopped = true
    }
  }, [])

  if (!found?.next) return null
  const { next, plan, progress } = found
  const waits = qazaWaitsUntil(config, now)

  const prayed = async () => {
    if (busy.current) return
    busy.current = true
    await adjustQaza(next, 'made')
    const after = count + 1 < plan.each ? await loadPlan() : null
    if (after?.next && after.progress.today < perDay(after.plan)) {
      setCount(count + 1)
      setFound(after)
    } else {
      onClose()
      showToast(t('qaza.madeToast', { name: prayerName(next) }), 'checkmark-circle')
    }
    busy.current = false
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.backdrop, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
        <Pressable style={styles.dismiss} onPress={onClose} accessibilityLabel={t('common.close')} />
        <View style={styles.window} accessibilityViewIsModal>
          <View style={styles.head}>
            <View style={styles.icon}>
              <Ionicons name={waits ? 'time-outline' : 'refresh'} size={20} color={mode === 'dark' ? '#9FE0CB' : '#155E4D'} />
            </View>
            <View style={styles.copy}>
              <Text style={styles.title} accessibilityRole="header">
                {waits ? t('plan.wait') : t('plan.ask', { prayer: prayerName(next) })}
              </Text>
              <Text style={styles.detail}>
                {waits
                  ? t('plan.waitBody', { time: formatClock(waits) })
                  : t('plan.today', { n: digits(progress.today), total: digits(perDay(plan)) })}
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('common.close')} style={styles.close}>
              <Ionicons name="close" size={19} color={paper.ink} />
            </Pressable>
          </View>
          {waits ? null : (
            <View style={styles.buttons}>
              <Pressable onPress={() => void prayed()} accessibilityRole="button" style={({ pressed }) => [styles.button, styles.main, pressed && styles.pressed]}>
                <Text style={[styles.buttonText, styles.mainText]}>{t('plan.prayed')}</Text>
              </Pressable>
              <Pressable onPress={onClose} accessibilityRole="button" style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
                <Text style={styles.buttonText}>{t('plan.notNow')}</Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>
    </Modal>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, backgroundColor: 'rgba(6,14,20,0.5)' },
    dismiss: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    window: { width: '100%', maxWidth: 420, borderRadius: 24, borderWidth: 1, borderColor: paper.line, backgroundColor: paper.card, padding: 18, gap: 16 },
    head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: mode === 'dark' ? '#1C3A35' : '#E3F2EC' },
    copy: { flex: 1, minWidth: 0, gap: 2 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 21, lineHeight: 27, color: paper.ink },
    detail: { fontFamily: 'Figtree_500Medium', fontSize: 13, lineHeight: 18, color: paper.muted },
    close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    buttons: { flexDirection: 'row', gap: 10 },
    button: { flex: 1, minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, backgroundColor: paper.chip },
    buttonText: { fontFamily: 'Figtree_700Bold', fontSize: 15, color: paper.ink, textAlign: 'center' },
    main: { backgroundColor: paper.accent },
    mainText: { color: paper.onAccent },
    pressed: { opacity: 0.75 },
  }
})
