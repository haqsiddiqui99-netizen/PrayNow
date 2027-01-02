import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Modal, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { showToast } from '@/src/components/AppToast'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import type { BackupAsk as Ask } from '@/src/hooks/useBackupAsk'
import { localeOf } from '@/src/hooks/useMosqueEvents'
import { useStartBackup } from '@/src/hooks/useStartBackup'
import { wantBackup, wasAsked } from '@/src/services/backup'
import { markedDays } from '@/src/utils/records'

/** "Bring back your records?" on a new phone, or once the offer to keep them safe. */
export function BackupAsk({ ask, onShown, onClose }: { ask: Ask; onShown: () => void; onClose: () => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { user } = useAuth()
  const { t, digits, language } = useLanguage()
  const start = useStartBackup()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const offer = ask.kind === 'offer'
  useEffect(() => {
    if (offer) onShown()
  }, [offer, onShown])

  const no = () => {
    if (busy) return
    if (!offer && user) void wasAsked(user.id)
    onClose()
  }
  const yes = async () => {
    if (busy) return
    if (!user) {
      await wantBackup()
      onClose()
      router.push('/login')
      return
    }
    setBusy(true)
    setError('')
    const result = await start(user.id)
    setBusy(false)
    if (!result) return
    if (!result.ok) return setError(result.text)
    onClose()
    showToast(offer ? result.text : t('safe.back'), 'checkmark-circle')
  }

  let title: string
  let body: string
  if (ask.kind === 'offer') {
    title = t('safe.offer', { n: digits(ask.days) })
    body = t(user ? 'safe.offerBody' : 'safe.offerGuest')
  } else {
    const { records, savedAt } = ask.found
    title = t('safe.restore')
    const date = savedAt ? digits(new Date(savedAt).toLocaleDateString(localeOf(language), { day: 'numeric', month: 'long', year: 'numeric' })) : ''
    body = [
      t('safe.restoreDays', { n: digits(markedDays(records.tracker ?? {})) }),
      records.qaza?.plan ? t('safe.restorePlan') : '',
      date ? t('safe.restoreDate', { date }) : '',
    ]
      .filter(Boolean)
      .join(' · ')
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={no} statusBarTranslucent>
      <View style={[styles.backdrop, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.window} accessibilityViewIsModal>
          <View style={styles.head}>
            <View style={styles.icon}>
              <Ionicons name={offer ? 'shield-checkmark-outline' : 'cloud-download-outline'} size={21} color={mode === 'dark' ? '#9FE0CB' : '#155E4D'} />
            </View>
            <View style={styles.copy}>
              <Text style={styles.title} accessibilityRole="header">
                {title}
              </Text>
              <Text style={styles.detail}>{body}</Text>
            </View>
          </View>
          {error ? (
            <Text style={styles.error} accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
          <View style={styles.buttons}>
            <Pressable onPress={() => void yes()} disabled={busy} accessibilityRole="button" style={({ pressed }) => [styles.button, styles.main, (pressed || busy) && styles.pressed]}>
              <Text style={[styles.buttonText, styles.mainText]}>{t(offer ? (user ? 'safe.turnOn' : 'inbox.signIn') : 'safe.bring')}</Text>
            </Pressable>
            <Pressable onPress={no} disabled={busy} accessibilityRole="button" style={({ pressed }) => [styles.button, (pressed || busy) && styles.pressed]}>
              <Text style={styles.buttonText}>{t(offer ? 'plan.notNow' : 'safe.fresh')}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, backgroundColor: 'rgba(6,14,20,0.5)' },
    window: { width: '100%', maxWidth: 420, borderRadius: 24, borderWidth: 1, borderColor: paper.line, backgroundColor: paper.card, padding: 18, gap: 16 },
    head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
    icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: mode === 'dark' ? '#1C3A35' : '#E3F2EC' },
    copy: { flex: 1, minWidth: 0, gap: 3 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 21, lineHeight: 27, color: paper.ink },
    detail: { fontFamily: 'Figtree_500Medium', fontSize: 13.5, lineHeight: 19, color: paper.muted },
    error: { fontFamily: 'Figtree_600SemiBold', fontSize: 13, lineHeight: 18, color: mode === 'dark' ? '#FF9A8F' : '#8C1D18' },
    buttons: { flexDirection: 'row', gap: 10 },
    button: { flex: 1, minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, backgroundColor: paper.chip },
    buttonText: { fontFamily: 'Figtree_700Bold', fontSize: 15, color: paper.ink, textAlign: 'center' },
    main: { backgroundColor: paper.accent },
    mainText: { color: paper.onAccent },
    pressed: { opacity: 0.7 },
  }
})
