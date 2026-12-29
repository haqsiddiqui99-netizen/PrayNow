import { Ionicons } from '@expo/vector-icons'
import { Modal, Pressable, Text, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import type { DoneAzan } from '@/src/services/api'
import type { BroadcastPrayer } from '@/src/types'

/** "5:32 PM" on this phone's clock. */
function clockOf(iso: string) {
  const at = new Date(iso)
  return `${at.getHours() % 12 || 12}:${String(at.getMinutes()).padStart(2, '0')} ${at.getHours() < 12 ? 'AM' : 'PM'}`
}

/** Says that an admin already gave this azan, or already told followers about it. */
export function AzanDoneNotice({ done, kind }: { done: DoneAzan; kind: 'given' | 'alerted' }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t, prayerName, formatClock } = useLanguage()
  const time = formatClock(clockOf(done.at))
  return (
    <View style={styles.box} accessibilityLiveRegion="polite">
      <Ionicons name={kind === 'given' ? 'checkmark-circle-outline' : 'notifications-outline'} size={21} color={mode === 'dark' ? '#9BE0B4' : '#14532D'} />
      <View style={styles.grow}>
        <Text style={styles.title}>
          {kind === 'given' ? t('again.given', { prayer: prayerName(done.prayer as BroadcastPrayer) }) : t('again.alerted')}
        </Text>
        <Text style={styles.sub}>{done.mine ? t('again.byYou', { time }) : t('again.by', { name: done.name || t('onAir.someone'), time })}</Text>
      </View>
    </View>
  )
}

/** The quieter button that takes the start button's place once the azan was given. */
export function GiveAgainButton({ onPress, disabled }: { onPress: () => void; disabled?: boolean }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t } = useLanguage()
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" style={({ pressed }) => [styles.btn, styles.quiet, styles.again, pressed && styles.pressed]}>
      <Ionicons name="mic-outline" size={17} color={paperColors(mode).ink} />
      <Text style={styles.quietText}>{disabled ? t('admin.wait') : t('again.button')}</Text>
    </Pressable>
  )
}

/** Asked before the same azan goes live a second time. */
export function GiveAgainDialog({ done, onCancel, onConfirm }: { done: DoneAzan | null; onCancel: () => void; onConfirm: () => void }) {
  const styles = useStyles()
  const { t, prayerName, formatClock } = useLanguage()
  if (!done) return null
  const time = formatClock(clockOf(done.at))
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onCancel} accessibilityLabel={t('mosque.cancel')}>
        <Pressable style={styles.dialog} onPress={() => {}} accessibilityViewIsModal>
          <Text style={styles.ask}>{t('again.ask', { prayer: prayerName(done.prayer as BroadcastPrayer) })}</Text>
          <Text style={styles.body}>
            {done.mine ? t('again.bodyYou', { time }) : t('again.body', { name: done.name || t('onAir.someone'), time })}
          </Text>
          <Pressable onPress={onCancel} accessibilityRole="button" style={({ pressed }) => [styles.btn, styles.main, pressed && styles.pressed]}>
            <Text style={styles.mainText}>{t('mosque.cancel')}</Text>
          </Pressable>
          <Pressable onPress={onConfirm} accessibilityRole="button" style={({ pressed }) => [styles.btn, styles.quiet, pressed && styles.pressed]}>
            <Text style={styles.quietText}>{t('again.yes')}</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const dark = mode === 'dark'
  const green = dark ? '#9BE0B4' : '#14532D'
  return {
    box: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14, padding: 14, borderRadius: 16, backgroundColor: dark ? '#17332A' : '#E8F3EC' },
    grow: { flex: 1, minWidth: 0 },
    title: { fontFamily: 'Figtree_700Bold', fontSize: 14, lineHeight: 20, color: green },
    sub: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 18, color: green, marginTop: 1 },
    btn: { minHeight: 46, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
    again: { marginTop: 12 },
    main: { backgroundColor: paper.accent, marginTop: 8 },
    mainText: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: paper.onAccent },
    quiet: { backgroundColor: paper.chip },
    quietText: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: paper.ink },
    pressed: { opacity: 0.75 },
    backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: 'rgba(6,14,20,0.5)' },
    dialog: { width: '100%', maxWidth: 380, borderRadius: 24, padding: 20, gap: 10, backgroundColor: paper.card },
    ask: { fontFamily: 'Figtree_700Bold', fontSize: 18, lineHeight: 26, color: paper.ink },
    body: { fontFamily: 'Figtree_500Medium', fontSize: 14, lineHeight: 21, color: paper.muted },
  }
})
