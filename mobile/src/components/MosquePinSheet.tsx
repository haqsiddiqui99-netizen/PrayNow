import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Modal, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { showToast } from '@/src/components/AppToast'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { readGate, sendPin } from '@/src/services/mosquePins'
import type { Mosque } from '@/src/types'

/** Someone standing at the mosque's gate sends that place. The app owner decides whether the pin moves. */
export function MosquePinSheet({ mosque, visible, onClose }: { mosque: Mosque; visible: boolean; onClose: () => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { user } = useAuth()
  const { t, mosqueName } = useLanguage()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (visible) setError('')
  }, [visible])

  const send = async () => {
    setBusy(true)
    setError('')
    try {
      const fix = await readGate()
      if (fix === 'denied') return setError(t('pin.denied'))
      if (fix === 'weak') return setError(t('pin.weak'))
      const { same } = await sendPin(mosque.id, fix)
      onClose()
      showToast(t(same ? 'pin.same' : 'pin.sent'), 'checkmark-circle')
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('correction.failed'))
    } finally {
      setBusy(false)
    }
  }
  const signIn = () => {
    onClose()
    router.push('/login')
  }
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.backdrop}>
        <Pressable style={styles.dismiss} onPress={onClose} accessibilityLabel={t('mosque.cancel')} />
        <View style={[styles.sheet, { paddingBottom: 16 + insets.bottom }]}>
          <View style={styles.head}>
            <View style={styles.headText}>
              <Text style={styles.title}>{t('pin.title')}</Text>
              <Text style={styles.sub}>{mosqueName(mosque)}</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('mosque.cancel')} style={styles.close}>
              <Ionicons name="close" size={18} color={paper.ink} />
            </Pressable>
          </View>
          <Text style={styles.body}>{t(user ? 'pin.how' : 'pin.signIn')}</Text>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Pressable onPress={user ? () => void send() : signIn} disabled={busy} accessibilityRole="button" style={[styles.main, busy && styles.dim]}>
            {busy ? <ActivityIndicator color={paper.onInk} /> : null}
            <Text style={styles.mainText}>{t(!user ? 'correction.signIn' : busy ? 'pin.finding' : 'pin.atGate')}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  return {
    backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(6,14,20,0.45)' },
    dismiss: { flex: 1 },
    sheet: { padding: 18, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: paper.card },
    head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
    headText: { flex: 1, minWidth: 0 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 22, lineHeight: 28, color: paper.ink },
    sub: { ...med, fontSize: 13.5, lineHeight: 19, color: paper.muted, marginTop: 2 },
    close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    body: { ...med, fontSize: 14.5, lineHeight: 21, color: paper.ink, marginTop: 14 },
    error: { ...med, fontSize: 13.5, lineHeight: 19, color: mode === 'dark' ? '#FF9A8F' : '#8C1D18', marginTop: 10 },
    main: { flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: 999, backgroundColor: paper.ink, marginTop: 18 },
    mainText: { fontFamily: 'Figtree_700Bold', fontSize: 15, color: paper.onInk },
    dim: { opacity: 0.7 },
  }
})
