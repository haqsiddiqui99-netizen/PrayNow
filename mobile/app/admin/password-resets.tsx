import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { dismissPasswordReset, fetchPasswordResets, makeResetCode, type PasswordReset } from '@/src/services/passwordReset'
import { whatsappDigits } from '@/src/utils/halalContact'
import { isAppAdmin } from '@/src/utils/roles'
import { timeAgo } from '@/src/utils/timeAgo'

const ROLE: Record<string, string> = { admin: 'App owner', mosque_manager: 'Mosque admin' }

const failText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.')

/** Always to the number on the account, never to one the person writes from. */
function whatsappUrl(item: PasswordReset, code: string) {
  const text = [
    `Assalamu alaikum${item.name ? ` ${item.name}` : ''}, your PrayNow password reset code is ${code}.`,
    'In the app, tap "Forgot password?", enter this mobile number, then tap "I already have a code".',
    'The code works once, for 24 hours. Do not share it. If you did not ask for it, ignore this message.',
  ].join('\n\n')
  return `https://wa.me/${whatsappDigits(item.mobile)}?text=${encodeURIComponent(text)}`
}

export default function PasswordResetsScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { user } = useAuth()
  const router = useRouter()
  const isOwner = isAppAdmin(user)
  const [items, setItems] = useState<PasswordReset[] | null>(null)
  // Codes made on this visit. The server never shows them again.
  const [codes, setCodes] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setItems((await fetchPasswordResets()).resets)
      setError('')
    } catch (e) {
      setError(failText(e))
    }
  }, [])

  useFocusEffect(
    useCallback(() => {
      if (isOwner) void load()
      else router.replace('/admin')
    }, [isOwner, load, router]),
  )

  const open = async (url: string, instead: string) => {
    try {
      await Linking.openURL(url)
    } catch {
      setError(instead)
    }
  }
  const openWhatsApp = (item: PasswordReset, code: string) =>
    open(whatsappUrl(item, code), `Could not open WhatsApp. Call ${item.mobile} and read out the code.`)

  const send = async (item: PasswordReset) => {
    setBusyId(item.userId)
    setError('')
    try {
      const { code } = await makeResetCode(item.userId)
      setCodes((now) => ({ ...now, [item.userId]: code }))
      await load()
      await openWhatsApp(item, code)
    } catch (e) {
      await load()
      setError(failText(e))
    } finally {
      setBusyId(null)
    }
  }

  const dismiss = async (item: PasswordReset) => {
    setBusyId(item.userId)
    setError('')
    try {
      await dismissPasswordReset(item.userId)
      await load()
    } catch (e) {
      await load()
      setError(failText(e))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} tintColor={paper.ink} />}>
      <View style={styles.inner}>
        <Text style={styles.lead}>
          Send the code only to the number shown here. If someone asks for it from another number, do not give it to them.
        </Text>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {!items && !error ? <ActivityIndicator color={paper.ink} style={styles.loader} /> : null}
        {items?.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="key-outline" size={26} color={paper.muted} />
            <Text style={styles.emptyText}>Nobody is waiting for a code.</Text>
          </View>
        ) : null}
        {items?.map((item) => {
          const waiting = item.status === 'waiting'
          const code = waiting ? undefined : codes[item.userId]
          const off = busyId !== null
          return (
            <View key={item.userId} style={[styles.card, busyId === item.userId && styles.dim]}>
              <View style={styles.top}>
                <Text style={styles.name}>{item.name || 'No name'}</Text>
                <Text style={styles.time}>
                  {waiting ? timeAgo(item.requestedAt) : `Code made ${timeAgo(item.sentAt ?? item.requestedAt)}`}
                </Text>
              </View>
              <Text style={styles.meta} selectable>
                {[item.mobile, ROLE[item.role]].filter(Boolean).join(' · ')}
              </Text>
              {code ? (
                <View style={styles.codeRow}>
                  <Text style={styles.code} selectable>
                    {code}
                  </Text>
                  <Text style={styles.meta}>Works once, for 24 hours</Text>
                </View>
              ) : null}
              <View style={styles.actions}>
                <Pressable
                  onPress={() => void (code ? openWhatsApp(item, code) : send(item))}
                  disabled={off}
                  accessibilityRole="button"
                  style={styles.send}>
                  <Ionicons name="logo-whatsapp" size={17} color="#FFFFFF" />
                  <Text style={styles.sendText}>{code ? 'Open WhatsApp' : waiting ? 'Send code' : 'Send a new code'}</Text>
                </Pressable>
                {code ? (
                  <Pressable
                    onPress={() => void open(`tel:+${whatsappDigits(item.mobile)}`, `Could not start the call. Number: ${item.mobile}`)}
                    disabled={off}
                    accessibilityRole="button"
                    style={styles.ghost}>
                    <Ionicons name="call-outline" size={16} color={paper.ink} />
                    <Text style={styles.ghostText}>Call</Text>
                  </Pressable>
                ) : null}
                <Pressable onPress={() => void dismiss(item)} disabled={off} accessibilityRole="button" style={styles.ghost}>
                  <Text style={styles.ghostText}>{waiting ? 'Not now' : 'Cancel code'}</Text>
                </Pressable>
              </View>
            </View>
          )
        })}
      </View>
    </ScrollView>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    page: { flex: 1, backgroundColor: paper.page },
    content: { padding: 16, paddingBottom: 40 },
    inner: { width: '100%', maxWidth: 880, alignSelf: 'center' },
    lead: { ...med, fontSize: 14, lineHeight: 20, color: paper.muted, marginBottom: 14 },
    error: { ...med, fontSize: 13.5, lineHeight: 19, color: mode === 'dark' ? '#FF9A8F' : '#8C1D18', marginBottom: 12 },
    loader: { marginTop: 32 },
    empty: { alignItems: 'center', gap: 8, paddingVertical: 40 },
    emptyText: { ...med, fontSize: 14, color: paper.muted },
    card: { backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 20, padding: 16, marginBottom: 10 },
    top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    name: { ...bold, fontSize: 16, color: paper.ink, flexShrink: 1 },
    time: { ...med, fontSize: 12.5, color: paper.muted },
    meta: { ...med, fontSize: 13.5, lineHeight: 19, color: paper.muted, marginTop: 3 },
    codeRow: { backgroundColor: paper.chip, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, marginTop: 12 },
    code: { ...bold, fontSize: 26, letterSpacing: 5, color: paper.ink },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
    send: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 42, paddingHorizontal: 18, borderRadius: 999, backgroundColor: '#1B5E52' },
    sendText: { ...bold, fontSize: 14, color: '#FFFFFF' },
    ghost: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 42, paddingHorizontal: 16, borderRadius: 999, backgroundColor: paper.chip },
    ghostText: { ...bold, fontSize: 13.5, color: paper.ink },
    dim: { opacity: 0.5 },
  }
})
