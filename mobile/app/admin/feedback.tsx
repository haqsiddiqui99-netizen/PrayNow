import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { fetchFeedback, setFeedbackStatus, type Feedback, type FeedbackTopic } from '@/src/services/api'
import { whatsappDigits } from '@/src/utils/halalContact'
import { isAppAdmin } from '@/src/utils/roles'
import { timeAgo } from '@/src/utils/timeAgo'

type Filter = 'new' | 'done' | 'all'

const TOPIC: Record<FeedbackTopic, string> = {
  problem: 'Problem',
  suggestion: 'Suggestion',
  time: 'Wrong time',
  other: 'Other',
}

/** Email when the contact is one, otherwise WhatsApp. */
function replyUrl(item: Feedback) {
  if (item.contact.includes('@')) {
    return `mailto:${encodeURIComponent(item.contact)}?subject=${encodeURIComponent('Your message to PrayNow')}`
  }
  const text = `Assalamu alaikum, this is the PrayNow team. Thank you for your message: "${item.message.slice(0, 200)}"`
  return `https://wa.me/${whatsappDigits(item.contact)}?text=${encodeURIComponent(text)}`
}

export default function FeedbackScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { user } = useAuth()
  const router = useRouter()
  const [filter, setFilter] = useState<Filter>('new')
  const [items, setItems] = useState<Feedback[]>([])
  const [newCount, setNewCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const latest = useRef(0)

  const load = useCallback(async () => {
    const turn = ++latest.current
    setLoading(true)
    setError('')
    try {
      const result = await fetchFeedback(filter)
      if (turn !== latest.current) return
      setItems(result.feedback)
      setNewCount(result.newCount)
    } catch (e) {
      if (turn === latest.current) setError(e instanceof Error ? e.message : 'Could not load feedback')
    } finally {
      if (turn === latest.current) setLoading(false)
    }
  }, [filter])

  useEffect(() => {
    if (!isAppAdmin(user)) {
      router.replace('/admin')
      return
    }
    void load()
  }, [user, router, load])

  const toggle = async (item: Feedback) => {
    const status = item.status === 'new' ? 'done' : 'new'
    setBusyId(item.id)
    setError('')
    try {
      await setFeedbackStatus(item.id, status)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update the message')
    } finally {
      setBusyId(null)
    }
  }

  const reply = async (item: Feedback) => {
    try {
      await Linking.openURL(replyUrl(item))
    } catch {
      setError(`Could not open WhatsApp or email. Contact: ${item.contact}`)
    }
  }

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} tintColor={paper.ink} />}>
      <View style={styles.inner}>
        <Text style={styles.lead}>Messages people send from Help and feedback.</Text>
        <View style={styles.filters} accessibilityRole="radiogroup">
          {(['new', 'done', 'all'] as const).map((key) => {
            const on = filter === key
            return (
              <Pressable
                key={key}
                onPress={() => {
                  if (on) return
                  setItems([])
                  setFilter(key)
                }}
                accessibilityRole="radio"
                aria-checked={on}
                style={[styles.filter, on && styles.filterOn]}>
                <Text style={[styles.filterText, on && styles.filterTextOn]}>
                  {key === 'new' ? `New${newCount ? ` ${newCount}` : ''}` : key === 'done' ? 'Done' : 'All'}
                </Text>
              </Pressable>
            )
          })}
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        {loading && items.length === 0 ? <ActivityIndicator color={paper.ink} style={styles.loader} /> : null}
        {!loading && !error && items.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="chatbubbles-outline" size={26} color={paper.muted} />
            <Text style={styles.emptyText}>{filter === 'new' ? 'No new messages.' : 'No messages here yet.'}</Text>
          </View>
        ) : null}
        {items.map((item) => (
          <View key={item.id} style={styles.card}>
            <View style={styles.top}>
              <View style={[styles.tag, item.topic === 'problem' && styles.tagProblem]}>
                <Text style={[styles.tagText, item.topic === 'problem' && styles.tagTextProblem]}>{TOPIC[item.topic] ?? 'Other'}</Text>
              </View>
              <Text style={styles.time}>{timeAgo(item.createdAt)}</Text>
            </View>
            <Text style={styles.message} selectable>
              {item.message}
            </Text>
            <Text style={styles.meta} selectable>
              {[item.userName || 'Guest', item.contact || 'no contact given', item.city, item.appVersion ? `app ${item.appVersion}` : '']
                .filter(Boolean)
                .join(' · ')}
            </Text>
            <View style={styles.actions}>
              {item.contact ? (
                <Pressable onPress={() => void reply(item)} accessibilityRole="link" style={styles.ghost}>
                  <Ionicons name={item.contact.includes('@') ? 'mail-outline' : 'logo-whatsapp'} size={16} color={paper.ink} />
                  <Text style={styles.ghostText}>Reply</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => void toggle(item)}
                disabled={busyId !== null}
                accessibilityRole="button"
                style={[styles.main, busyId === item.id && styles.dim]}>
                <Text style={styles.mainText}>{item.status === 'new' ? 'Mark done' : 'Move back to new'}</Text>
              </Pressable>
            </View>
          </View>
        ))}
      </View>
    </ScrollView>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const paper = paperColors(mode)
  const danger = dark ? '#FF9A8F' : '#8C1D18'
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    page: { flex: 1, backgroundColor: paper.page },
    content: { padding: 16, paddingBottom: 40 },
    inner: { width: '100%', maxWidth: 880, alignSelf: 'center' },
    lead: { ...med, fontSize: 14, lineHeight: 20, color: paper.muted, marginBottom: 12 },
    filters: { flexDirection: 'row', gap: 8, marginBottom: 14 },
    filter: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, borderColor: paper.line, backgroundColor: paper.card },
    filterOn: { backgroundColor: paper.ink, borderColor: paper.ink },
    filterText: { ...bold, fontSize: 13.5, color: paper.ink },
    filterTextOn: { color: paper.onInk },
    error: { ...med, fontSize: 13.5, lineHeight: 19, color: danger, marginBottom: 12 },
    loader: { marginTop: 32 },
    empty: { alignItems: 'center', gap: 8, paddingVertical: 40 },
    emptyText: { ...med, fontSize: 14, color: paper.muted },
    card: { backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 20, padding: 16, marginBottom: 10 },
    top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    tag: { paddingHorizontal: 11, paddingVertical: 4, borderRadius: 999, backgroundColor: paper.chip },
    tagProblem: { backgroundColor: dark ? '#3A1F1D' : '#FBEAE8' },
    tagText: { ...bold, fontSize: 12, color: paper.ink },
    tagTextProblem: { color: danger },
    time: { ...med, fontSize: 12.5, color: paper.muted },
    message: { ...med, fontSize: 15, lineHeight: 22, color: paper.ink, marginTop: 10 },
    meta: { ...med, fontSize: 12.5, lineHeight: 18, color: paper.muted, marginTop: 8 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
    ghost: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 16, borderRadius: 999, backgroundColor: paper.chip },
    ghostText: { ...bold, fontSize: 13.5, color: paper.ink },
    main: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 18, borderRadius: 999, backgroundColor: paper.ink },
    mainText: { ...bold, fontSize: 13.5, color: paper.onInk },
    dim: { opacity: 0.5 },
  }
})
