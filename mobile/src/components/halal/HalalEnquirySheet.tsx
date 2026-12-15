import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { showToast } from '@/src/components/AppToast'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { sendHalalEnquiry, type HalalListing } from '@/src/services/api'

/** "Ask for a quote": the user's details go to PrayNow, which passes them to the business and tracks the lead. */
export function HalalEnquirySheet({ listing, onClose }: { listing: HalalListing | null; onClose: () => void }) {
  const styles = useStyles()
  const insets = useSafeAreaInsets()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t } = useLanguage()
  const { user } = useAuth()
  const router = useRouter()
  const [name, setName] = useState('')
  const [mobile, setMobile] = useState('')
  const [group, setGroup] = useState('')
  const [when, setWhen] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!listing) return
    setName((v) => v || user?.name || '')
    setMobile((v) => v || user?.mobile || '')
    setError('')
  }, [listing, user?.name, user?.mobile])

  if (!listing) return null

  const send = async () => {
    if (!name.trim()) return setError(t('halal.needName'))
    if (mobile.replace(/\D/g, '').length < 8) return setError(t('halal.needPhone'))
    setBusy(true)
    setError('')
    try {
      await sendHalalEnquiry(listing.id, {
        name: name.trim(),
        mobile: mobile.trim(),
        groupSize: Number(group.replace(/\D/g, '')) || 0,
        travelWhen: when.trim(),
        message: message.trim(),
      })
      setGroup('')
      setWhen('')
      setMessage('')
      onClose()
      showToast(t('halal.eSent'))
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('halal.sendFail'))
    } finally {
      setBusy(false)
    }
  }

  const field = (label: string, value: string, onChange: (v: string) => void, extra?: object) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput value={value} onChangeText={onChange} style={styles.input} placeholderTextColor={paper.faint} {...extra} />
    </View>
  )

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel={t('common.close')} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.wrap}>
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 14 }]}>
          <View style={styles.head}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{t('halal.eTitle', { name: listing.name })}</Text>
              <Text style={styles.sub}>{t('halal.eSub', { name: listing.name })}</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10} accessibilityLabel={t('common.close')}>
              <Ionicons name="close" size={22} color={paper.muted} />
            </Pressable>
          </View>
          {!user ? (
            <View>
              <Text style={styles.sub}>{t('halal.eSignIn')}</Text>
              <Pressable
                style={styles.send}
                onPress={() => {
                  onClose()
                  router.push('/login')
                }}>
                <Text style={styles.sendText}>{t('auth.signIn')}</Text>
              </Pressable>
            </View>
          ) : (
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {field(t('halal.eName'), name, setName, { maxLength: 120 })}
              {field(t('halal.eMobile'), mobile, setMobile, { keyboardType: 'phone-pad', maxLength: 20 })}
              <View style={styles.row}>
                <View style={{ flex: 1 }}>{field(t('halal.eGroup'), group, setGroup, { keyboardType: 'number-pad', maxLength: 3 })}</View>
                <View style={{ flex: 1.4 }}>{field(t('halal.eWhen'), when, setWhen, { maxLength: 60 })}</View>
              </View>
              {field(t('halal.eMessage'), message, setMessage, { multiline: true, maxLength: 1000, style: [styles.input, styles.multi] })}
              {error ? <Text style={styles.error}>{error}</Text> : null}
              <Pressable onPress={() => void send()} disabled={busy} style={[styles.send, busy && { opacity: 0.7 }]}>
                {busy ? <ActivityIndicator color={paper.onInk} /> : null}
                <Text style={styles.sendText}>{busy ? t('halal.sending') : t('halal.eSend')}</Text>
              </Pressable>
            </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    scrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(5,12,14,0.55)' },
    wrap: { flex: 1, justifyContent: 'flex-end' },
    sheet: { maxHeight: '92%', paddingHorizontal: 16, paddingTop: 16, backgroundColor: paper.page, borderTopLeftRadius: 28, borderTopRightRadius: 28 },
    head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 12 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 22, color: paper.ink },
    sub: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 18, color: paper.muted, marginTop: 3 },
    field: { marginBottom: 10 },
    label: { fontFamily: 'Figtree_700Bold', fontSize: 12, color: paper.muted, marginBottom: 5 },
    input: { fontFamily: 'Figtree_500Medium', fontSize: 14.5, color: paper.ink, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14, borderWidth: 1, borderColor: paper.line, backgroundColor: paper.card },
    multi: { minHeight: 70, textAlignVertical: 'top' },
    row: { flexDirection: 'row', gap: 10 },
    error: { fontFamily: 'Figtree_600SemiBold', fontSize: 13, color: '#C2321F', marginTop: 6 },
    send: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 12, paddingVertical: 14, borderRadius: 999, backgroundColor: paper.ink },
    sendText: { fontFamily: 'Figtree_800ExtraBold', fontSize: 15, color: paper.onInk },
  }
})
