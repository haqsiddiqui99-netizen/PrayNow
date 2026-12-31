import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { showToast } from '@/src/components/AppToast'
import { KeyboardLift } from '@/src/components/KeyboardLift'
import { CompactTime, useSaveAfterTyping } from '@/src/components/PrayerTimeFields'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { sendBoardTimes } from '@/src/services/boardTimes'
import { readGate } from '@/src/services/mosquePins'
import type { Mosque } from '@/src/types'
import { boardNames, shownTime, SUNSET, wrongTime, type BoardName, type BoardTimes } from '@/src/utils/boardTimes'

/** Someone at the mosque types the jamaat times on its board. Its admin or the app owner decides whether they are shown. */
export function BoardTimesSheet({ mosque, visible, onClose }: { mosque: Mosque; visible: boolean; onClose: () => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { user } = useAuth()
  const { t, mosqueName } = useLanguage()
  const signIn = () => {
    onClose()
    router.push('/login')
  }
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardLift style={styles.backdrop}>
        <Pressable style={styles.dismiss} onPress={onClose} accessibilityLabel={t('mosque.cancel')} />
        <View style={[styles.sheet, { paddingBottom: 16 + insets.bottom }]}>
          <View style={styles.head}>
            <View style={styles.headText}>
              <Text style={styles.title}>{t('seen.title')}</Text>
              <Text style={styles.sub}>{mosqueName(mosque)}</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('mosque.cancel')} style={styles.close}>
              <Ionicons name="close" size={18} color={paperColors(mode).ink} />
            </Pressable>
          </View>
          {user ? (
            <TimesForm mosque={mosque} onSent={onClose} />
          ) : (
            <>
              <Text style={styles.body}>{t('seen.signIn')}</Text>
              <Pressable onPress={signIn} accessibilityRole="button" style={styles.main}>
                <Text style={styles.mainText}>{t('correction.signIn')}</Text>
              </Pressable>
            </>
          )}
        </View>
      </KeyboardLift>
    </Modal>
  )
}

/** Starts empty each time the sheet opens. */
function TimesForm({ mosque, onSent }: { mosque: Mosque; onSent: () => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t, prayerName, formatClock } = useLanguage()
  const [times, setTimes] = useState<BoardTimes>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (name: BoardName, value: string) => setTimes((prev) => ({ ...prev, [name]: value }))
  const clock = (value: string) => (value === SUNSET ? t('seen.sunset') : formatClock(value))

  const send = async () => {
    if (busy) return
    const filled = Object.fromEntries(Object.entries(times).filter(([, value]) => value)) as BoardTimes
    if (!Object.keys(filled).length) return setError(t('seen.none'))
    const wrong = wrongTime(filled)
    if (wrong) return setError(t('seen.wrong', { prayer: prayerName(wrong) }))
    setBusy(true)
    setError('')
    try {
      const fix = await readGate()
      if (fix === 'denied') return setError(t('pin.denied'))
      if (fix === 'weak') return setError(t('pin.weak'))
      await sendBoardTimes(mosque.id, filled, fix)
      onSent()
      showToast(t('seen.sent'), 'checkmark-circle')
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('correction.failed'))
    } finally {
      setBusy(false)
    }
  }
  const sendTyped = useSaveAfterTyping(() => void send())

  return (
    <>
      <ScrollView bounces={false} keyboardShouldPersistTaps="handled" style={styles.scroll}>
        <Text style={styles.body}>{t('seen.how')}</Text>
        {boardNames(mosque).map((name) => {
          const shown = shownTime(mosque, name)
          const sunset = times[name] === SUNSET
          return (
            <View key={name} style={styles.row}>
              <View style={styles.name}>
                <Text style={styles.prayer}>{prayerName(name)}</Text>
                {shown ? <Text style={styles.sub}>{t('correction.shownNow', { value: clock(shown) })}</Text> : null}
              </View>
              {name === 'Maghrib' ? (
                <Pressable
                  onPress={() => set(name, sunset ? '' : SUNSET)}
                  accessibilityRole="checkbox"
                  aria-checked={sunset}
                  style={[styles.chip, sunset && styles.chipOn]}>
                  <Text style={[styles.chipText, sunset && styles.chipTextOn]}>{t('seen.sunset')}</Text>
                </Pressable>
              ) : null}
              {sunset ? null : (
                <CompactTime
                  value={times[name] ?? ''}
                  periodHint={name === 'Fajr' ? 'AM' : 'PM'}
                  label={t('admin.slotA11y', { name: prayerName(name), slot: t('mosque.jamat') })}
                  onChange={(next) => set(name, next)}
                />
              )}
            </View>
          )
        })}
        <Text style={[styles.sub, styles.note]}>{t('seen.near')}</Text>
      </ScrollView>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable onPress={sendTyped} disabled={busy} accessibilityRole="button" style={[styles.main, busy && styles.dim]}>
        {busy ? <ActivityIndicator color={paper.onInk} /> : null}
        <Text style={styles.mainText}>{t(busy ? 'pin.finding' : 'seen.send')}</Text>
      </Pressable>
    </>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(6,14,20,0.45)' },
    dismiss: { flex: 1, minHeight: 40 },
    sheet: { flexShrink: 1, padding: 18, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: paper.card },
    head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
    headText: { flex: 1, minWidth: 0 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 22, lineHeight: 28, color: paper.ink },
    sub: { ...med, fontSize: 13, lineHeight: 18, color: paper.muted },
    close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    scroll: { flexGrow: 0, flexShrink: 1 },
    body: { ...med, fontSize: 14.5, lineHeight: 21, color: paper.ink, marginTop: 12, marginBottom: 6 },
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 8,
      minHeight: 54,
      paddingVertical: 8,
      borderBottomWidth: 1,
      borderBottomColor: paper.line,
    },
    name: { flex: 1, minWidth: 90 },
    prayer: { ...bold, fontSize: 15, lineHeight: 20, color: paper.ink },
    chip: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 999, backgroundColor: paper.chip },
    chipOn: { backgroundColor: paper.ink },
    chipText: { ...bold, fontSize: 13, color: paper.ink },
    chipTextOn: { color: paper.onInk },
    note: { marginTop: 12 },
    error: { ...med, fontSize: 13.5, lineHeight: 19, color: mode === 'dark' ? '#FF9A8F' : '#8C1D18', marginTop: 10 },
    main: {
      flexDirection: 'row',
      gap: 10,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 48,
      borderRadius: 999,
      backgroundColor: paper.ink,
      marginTop: 14,
    },
    mainText: { ...bold, fontSize: 15, color: paper.onInk },
    dim: { opacity: 0.7 },
  }
})
