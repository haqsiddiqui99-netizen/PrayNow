import { Ionicons } from '@expo/vector-icons'
import { useEffect, useRef, useState } from 'react'
import { AppState, Keyboard, Modal, Pressable, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { showToast } from '@/src/components/AppToast'
import { paperColors } from '@/src/constants/theme'
import { useCityPrayer } from '@/src/context/CityPrayerContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { loadLastCall, saveLastCall } from '@/src/services/lastCall'
import { dateKey, loadTracker, markPrayed, TRACKED_PRAYERS, type DayLog } from '@/src/services/prayerTracker'
import type { PrayerName } from '@/src/types'
import { dayToCheck } from '@/src/utils/lastCall'
import { lastNamaz } from '@/src/utils/jamaats'
import { getLivePrayerInfo } from '@/src/utils/prayerSchedule'

/** After the page, or the window before it, has settled. */
const WAIT_MS = 1500

/** Once a day, when only some of its prayers are marked: tick the ones that were prayed but forgotten, before they count as missed. */
export function DayCheck({ onUp, onClose }: { onUp: () => void; onClose: () => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const insets = useSafeAreaInsets()
  const { t, prayerName } = useLanguage()
  const { config } = useCityPrayer()
  const [asked, setAsked] = useState<{ day: Date; today: boolean; log: DayLog } | null>(null)
  const [ticked, setTicked] = useState<PrayerName[]>([])
  const now = useRef({ config, onUp })
  now.current = { config, onUp }
  const up = asked !== null

  useEffect(() => {
    if (up) return
    let timer: ReturnType<typeof setTimeout> | null = null
    let stopped = false
    const look = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        void Promise.all([loadTracker(), loadLastCall()]).then(([store, { check, checked, pause }]) => {
          if (stopped || !check || Keyboard.isVisible() || AppState.currentState !== 'active') return
          const date = new Date()
          const due = dayToCheck(store, pause, checked, lastNamaz(date, getLivePrayerInfo(date, now.current.config)))
          if (!due) return
          setAsked({ ...due, log: store[dateKey(due.day)] ?? {} })
          now.current.onUp()
        })
      }, WAIT_MS)
    }
    look()
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') look()
    })
    return () => {
      stopped = true
      if (timer) clearTimeout(timer)
      sub.remove()
    }
  }, [up])

  if (!asked) return null

  const close = () => {
    void saveLastCall({ checked: dateKey(asked.day) })
    onClose()
  }
  const save = async () => {
    close()
    for (const name of ticked) await markPrayed(name, asked.day)
    if (ticked.length) showToast(t('check.saved'), 'checkmark-circle')
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
      <View style={[styles.backdrop, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
        <Pressable style={styles.dismiss} onPress={close} accessibilityLabel={t('common.close')} />
        <View style={styles.window} accessibilityViewIsModal>
          <View style={styles.head}>
            <View style={styles.icon}>
              <Ionicons name="moon-outline" size={20} color={styles.iconInk.color} />
            </View>
            <View style={styles.copy}>
              <Text style={styles.title} accessibilityRole="header">
                {t(asked.today ? 'check.today' : 'check.yesterday')}
              </Text>
              <Text style={styles.detail}>{t('check.hint')}</Text>
            </View>
            <Pressable onPress={close} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('common.close')} style={styles.close}>
              <Ionicons name="close" size={19} color={paper.ink} />
            </Pressable>
          </View>
          <ScrollView bounces={false} style={styles.scroll}>
            {TRACKED_PRAYERS.map((name) => {
              const before = Boolean(asked.log[name])
              const on = before || ticked.includes(name)
              return (
                <Pressable
                  key={name}
                  disabled={before}
                  onPress={() => setTicked((list) => (list.includes(name) ? list.filter((item) => item !== name) : [...list, name]))}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on, disabled: before }}
                  accessibilityLabel={prayerName(name)}
                  style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                  <Text style={styles.name}>{prayerName(name === 'Dhuhr' && asked.day.getDay() === 5 ? 'Juma' : name)}</Text>
                  {on ? null : <Text style={styles.detail}>{t('check.tap')}</Text>}
                  <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={on ? styles.iconInk.color : paper.muted} />
                </Pressable>
              )
            })}
          </ScrollView>
          <View style={styles.foot}>
            <Pressable onPress={() => void save()} accessibilityRole="button" style={({ pressed }) => [styles.save, pressed && styles.pressed]}>
              <Text style={styles.saveText}>{t('five.save')}</Text>
            </Pressable>
            <Text style={[styles.detail, styles.note]}>{t('check.qaza')}</Text>
          </View>
        </View>
      </View>
    </Modal>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const dark = mode === 'dark'
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, backgroundColor: 'rgba(6,14,20,0.5)' },
    dismiss: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    window: { width: '100%', maxWidth: 420, maxHeight: '100%', flexShrink: 1, borderRadius: 24, borderWidth: 1, borderColor: paper.line, backgroundColor: paper.card, overflow: 'hidden' },
    head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12 },
    icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? '#1C3A35' : '#E3F2EC' },
    iconInk: { color: dark ? '#9FE0CB' : '#155E4D' },
    copy: { flex: 1, minWidth: 0, gap: 1 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 21, lineHeight: 27, color: paper.ink },
    detail: { ...med, fontSize: 13, lineHeight: 18, color: paper.muted },
    close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    scroll: { flexGrow: 0, flexShrink: 1 },
    row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, borderTopWidth: 1, borderTopColor: paper.line },
    name: { ...bold, flex: 1, fontSize: 15, lineHeight: 20, color: paper.ink },
    pressed: { opacity: 0.75 },
    foot: { paddingHorizontal: 18, paddingVertical: 14, borderTopWidth: 1, borderTopColor: paper.line, gap: 10 },
    save: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.accent },
    saveText: { ...bold, fontSize: 15, color: paper.onAccent },
    note: { textAlign: 'center' },
  }
})
