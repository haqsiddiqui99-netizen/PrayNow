import { Ionicons } from '@expo/vector-icons'
import Constants from 'expo-constants'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { useLocation } from '@/src/context/LocationContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import type { TranslationKey } from '@/src/i18n/translations'
import { submitFeedback, type FeedbackTopic } from '@/src/services/api'
import { scriptTextStyle } from '@/src/utils/scriptText'

const TOPICS: { id: FeedbackTopic; label: TranslationKey }[] = [
  { id: 'problem', label: 'feedback.problem' },
  { id: 'suggestion', label: 'feedback.suggestion' },
  { id: 'time', label: 'feedback.time' },
  { id: 'other', label: 'feedback.other' },
]
const MAX_MESSAGE = 1000

function contactLooksRight(value: string) {
  if (!value) return true
  const digits = value.replace(/\D/g, '').length
  if (/^[+\d\s()-]+$/.test(value)) return digits >= 8 && digits <= 15
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)
}

/** One dialog to write to the PrayNow team. What was typed is kept if it is closed by mistake. */
export function FeedbackDialog({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const insets = useSafeAreaInsets()
  const { user } = useAuth()
  const { location } = useLocation()
  const { t, digits, isRTL, language } = useLanguage()
  const [topic, setTopic] = useState<FeedbackTopic>('problem')
  const [message, setMessage] = useState('')
  const [contact, setContact] = useState('')
  const [error, setError] = useState<{ field: 'message' | 'contact' | 'send'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const sending = useRef(false)
  const align = { textAlign: isRTL ? ('right' as const) : ('left' as const) }

  useEffect(() => {
    if (!visible) return
    setSent(false)
    setError(null)
    setContact((current) => current || user?.mobile || '')
  }, [visible, user?.mobile])

  const send = async () => {
    if (sending.current) return
    const text = message.trim()
    if (text.length < 5) return setError({ field: 'message', text: t('feedback.needMessage') })
    if (!contactLooksRight(contact.trim())) return setError({ field: 'contact', text: t('feedback.badContact') })
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      await submitFeedback({
        topic,
        message: text,
        contact: contact.trim(),
        city: location.supportedCity?.name ?? location.city ?? '',
        appVersion: `${Constants.expoConfig?.version ?? '1.0.0'} ${Platform.OS}`,
      })
      setMessage('')
      setTopic('problem')
      setSent(true)
    } catch {
      setError({ field: 'send', text: t('feedback.failed') })
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView
        style={[styles.backdrop, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={styles.dismiss} onPress={onClose} accessibilityLabel={t('common.close')} />
        <View style={styles.dialog} accessibilityViewIsModal>
          {sent ? (
            <View style={styles.done}>
              <View style={styles.doneIcon}>
                <Ionicons name="checkmark" size={28} color={paper.onAccent} />
              </View>
              <Text style={[styles.title, scriptTextStyle(22, language)]}>{t('feedback.thanks')}</Text>
              <Text style={styles.doneText}>{t('feedback.thanksText')}</Text>
              <Pressable onPress={onClose} accessibilityRole="button" style={({ pressed }) => [styles.send, styles.sendWide, pressed && styles.pressed]}>
                <Text style={styles.sendText}>{t('common.close')}</Text>
              </Pressable>
            </View>
          ) : (
            <ScrollView bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
              <View style={styles.head}>
                <View style={styles.headText}>
                  <Text style={[styles.title, scriptTextStyle(22, language)]}>{t('feedback.title')}</Text>
                  <Text style={styles.sub}>{t('feedback.sub')}</Text>
                </View>
                <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('common.close')} style={styles.close}>
                  <Ionicons name="close" size={18} color={paper.ink} />
                </Pressable>
              </View>

              <Text style={styles.label}>{t('feedback.topic')}</Text>
              <View style={styles.topics} accessibilityRole="radiogroup" accessibilityLabel={t('feedback.topic')}>
                {TOPICS.map((item) => {
                  const on = topic === item.id
                  return (
                    <Pressable
                      key={item.id}
                      onPress={() => setTopic(item.id)}
                      accessibilityRole="radio"
                      aria-checked={on}
                      style={[styles.topic, on && styles.topicOn]}>
                      <Text style={[styles.topicText, on && styles.topicTextOn]}>{t(item.label)}</Text>
                    </Pressable>
                  )
                })}
              </View>

              <Text style={styles.label}>{t('feedback.message')}</Text>
              <TextInput
                value={message}
                onChangeText={(value) => {
                  setMessage(value)
                  if (error) setError(null)
                }}
                placeholder={t('feedback.messageHint')}
                placeholderTextColor={paper.faint}
                accessibilityLabel={t('feedback.message')}
                maxLength={MAX_MESSAGE}
                multiline
                style={[styles.input, styles.message, align, error?.field === 'message' && styles.inputBad]}
              />
              <View style={styles.under}>
                <Text style={styles.error}>{error?.field === 'message' ? error.text : ''}</Text>
                <Text style={styles.count}>{digits(`${message.length} / ${MAX_MESSAGE}`)}</Text>
              </View>

              <Text style={styles.label}>
                {t('feedback.contact')} <Text style={styles.optional}>{t('feedback.optional')}</Text>
              </Text>
              <TextInput
                value={contact}
                onChangeText={(value) => {
                  setContact(value)
                  if (error) setError(null)
                }}
                placeholder={t('feedback.contactHint')}
                placeholderTextColor={paper.faint}
                accessibilityLabel={t('feedback.contact')}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={120}
                style={[styles.input, align, error?.field === 'contact' && styles.inputBad]}
              />
              {error && error.field !== 'message' ? (
                <Text style={[styles.error, styles.errorBelow]} accessibilityLiveRegion="polite">
                  {error.text}
                </Text>
              ) : null}

              <Pressable
                onPress={() => void send()}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel={t('feedback.send')}
                style={({ pressed }) => [styles.send, pressed && styles.pressed]}>
                {busy ? <ActivityIndicator color={paper.onInk} /> : <Text style={styles.sendText}>{t('feedback.send')}</Text>}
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
  const danger = mode === 'dark' ? '#FF9A8F' : '#B3261E'
  return {
    backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, backgroundColor: 'rgba(6,14,20,0.5)' },
    dismiss: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    dialog: {
      width: '100%',
      maxWidth: 460,
      maxHeight: '100%',
      flexShrink: 1,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: paper.line,
      backgroundColor: paper.card,
      overflow: 'hidden',
    },
    body: { padding: 18 },
    head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
    headText: { flex: 1, minWidth: 0 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 22, lineHeight: 28, color: paper.ink },
    sub: { fontFamily: 'Figtree_500Medium', fontSize: 13.5, lineHeight: 19, color: paper.muted, marginTop: 2 },
    close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    label: { fontFamily: 'Figtree_700Bold', fontSize: 13.5, color: paper.ink, marginTop: 16, marginBottom: 8 },
    optional: { fontFamily: 'Figtree_500Medium', fontSize: 13, color: paper.muted },
    topics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    topic: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, backgroundColor: paper.chip },
    topicOn: { backgroundColor: paper.ink },
    topicText: { fontFamily: 'Figtree_600SemiBold', fontSize: 13.5, color: paper.ink },
    topicTextOn: { color: paper.onInk },
    input: {
      minHeight: 46,
      paddingHorizontal: 14,
      paddingVertical: 11,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: paper.line,
      backgroundColor: paper.page,
      fontFamily: 'Figtree_500Medium',
      fontSize: 15,
      color: paper.ink,
    },
    inputBad: { borderColor: danger },
    message: { minHeight: 110, maxHeight: 200, textAlignVertical: 'top' },
    under: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 5 },
    count: { fontFamily: 'Figtree_500Medium', fontSize: 12, color: paper.muted },
    error: { flex: 1, fontFamily: 'Figtree_600SemiBold', fontSize: 12.5, lineHeight: 18, color: danger },
    errorBelow: { flex: 0, marginTop: 8 },
    send: { alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: 24, marginTop: 18, backgroundColor: paper.ink },
    sendWide: { alignSelf: 'stretch' },
    sendText: { fontFamily: 'Figtree_700Bold', fontSize: 15, color: paper.onInk },
    pressed: { opacity: 0.85 },
    done: { alignItems: 'center', padding: 24 },
    doneIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.accent, marginBottom: 14 },
    doneText: { fontFamily: 'Figtree_500Medium', fontSize: 14, lineHeight: 21, color: paper.muted, textAlign: 'center', marginTop: 4 },
  }
})
