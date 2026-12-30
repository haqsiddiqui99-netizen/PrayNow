import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { fetchProblems, setProblemFixed, type AppProblem } from '@/src/services/problems'
import { copyText } from '@/src/utils/donation'
import { isAppAdmin } from '@/src/utils/roles'
import { shortDate, timeAgo } from '@/src/utils/timeAgo'

const phonesText = (n: number) => `${n} ${n === 1 ? 'phone' : 'phones'}`

const detailsOf = (item: AppProblem) =>
  [
    `PrayNow problem: ${item.page}`,
    item.message,
    `${phonesText(item.phones)}, first ${item.firstSeen}, last ${item.lastSeen}${item.cameBack ? ', came back after a fix' : ''}`,
    `Phones: ${[...item.models, ...item.systems].join(', ')}`,
    `App: ${item.versions.join(', ')}`,
    ...item.notes.map((note) => `Note: ${note}`),
    item.stack,
  ].join('\n')

export default function AppProblemsScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { user } = useAuth()
  const router = useRouter()
  const [fixed, setFixed] = useState(false)
  const [items, setItems] = useState<AppProblem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [broken, setBroken] = useState(false)
  const latest = useRef(0)

  const load = useCallback(async () => {
    const turn = ++latest.current
    setLoading(true)
    setError('')
    try {
      const rows = await fetchProblems(fixed)
      if (turn === latest.current) setItems(rows)
    } catch (e) {
      if (turn === latest.current) setError(e instanceof Error ? e.message : 'Could not load the problems')
    } finally {
      if (turn === latest.current) setLoading(false)
    }
  }, [fixed])

  useEffect(() => {
    if (!isAppAdmin(user)) {
      router.replace('/admin')
      return
    }
    void load()
  }, [user, router, load])

  const mark = async (item: AppProblem) => {
    setBusyId(item.id)
    try {
      await setProblemFixed(item.id, !fixed)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update the problem')
    } finally {
      setBusyId(null)
    }
  }
  const copy = async (item: AppProblem) => {
    if (await copyText(detailsOf(item))) showToast('Details copied', 'checkmark-circle')
    else setError('Could not copy. Please try again.')
  }

  if (broken) throw new Error('Test problem from the App problems page')

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} tintColor={paper.ink} />}>
      <View style={styles.inner}>
        <Text style={styles.lead}>Pages that broke while people used the app. Reports are deleted after 60 days.</Text>
        <View style={styles.filters} accessibilityRole="radiogroup">
          {[false, true].map((key) => {
            const on = fixed === key
            return (
              <Pressable
                key={String(key)}
                onPress={() => {
                  if (on) return
                  setItems([])
                  setFixed(key)
                }}
                accessibilityRole="radio"
                aria-checked={on}
                style={[styles.filter, on && styles.filterOn]}>
                <Text style={[styles.filterText, on && styles.filterTextOn]}>{key ? 'Fixed' : 'Open'}</Text>
              </Pressable>
            )
          })}
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        {loading && items.length === 0 ? <ActivityIndicator color={paper.ink} style={styles.loader} /> : null}
        {!loading && !error && items.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="checkmark-circle-outline" size={26} color={paper.muted} />
            <Text style={styles.emptyText}>{fixed ? 'Nothing marked as fixed.' : 'No open problems.'}</Text>
          </View>
        ) : null}
        {items.map((item) => (
          <View key={item.id} style={styles.card}>
            <View style={styles.top}>
              <Text style={styles.name}>{item.page}</Text>
              {item.cameBack ? <Text style={[styles.tag, styles.tagBack]}>Came back</Text> : null}
              <Text style={styles.tag}>{phonesText(item.phones)}</Text>
            </View>
            <Text style={styles.message} numberOfLines={3} selectable>
              {item.message}
            </Text>
            <Text style={styles.meta}>
              {[item.models.join(', '), item.systems.join(', '), `last seen ${timeAgo(item.lastSeen)}`].filter(Boolean).join(' · ')}
            </Text>
            {item.fixedAt ? <Text style={styles.meta}>{`Marked fixed on ${shortDate(item.fixedAt)}`}</Text> : null}
            {item.notes.map((note) => (
              <Text key={note} style={styles.note} selectable>{`“${note}”`}</Text>
            ))}
            <View style={styles.actions}>
              <Pressable onPress={() => void copy(item)} accessibilityRole="button" style={[styles.btn, styles.main]}>
                <Text style={[styles.btnText, styles.mainText]}>Copy details</Text>
              </Pressable>
              <Pressable
                onPress={() => void mark(item)}
                disabled={busyId !== null}
                accessibilityRole="button"
                style={[styles.btn, busyId === item.id && styles.dim]}>
                <Text style={styles.btnText}>{fixed ? 'Move back to open' : 'Mark fixed'}</Text>
              </Pressable>
            </View>
          </View>
        ))}
        {__DEV__ ? (
          <Pressable onPress={() => setBroken(true)} accessibilityRole="button" style={[styles.btn, styles.test]}>
            <Text style={styles.btnText}>Break this page (local testing only)</Text>
          </Pressable>
        ) : null}
      </View>
    </ScrollView>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const paper = paperColors(mode)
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
    error: { ...med, fontSize: 13.5, lineHeight: 19, color: dark ? '#FF9A8F' : '#8C1D18', marginBottom: 12 },
    loader: { marginTop: 32 },
    empty: { alignItems: 'center', gap: 8, paddingVertical: 40 },
    emptyText: { ...med, fontSize: 14, color: paper.muted },
    card: { backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 20, padding: 16, marginBottom: 10 },
    top: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    name: { ...bold, flexGrow: 1, fontSize: 16, color: paper.ink },
    tag: { ...bold, fontSize: 12, color: paper.ink, paddingHorizontal: 11, paddingVertical: 4, borderRadius: 999, overflow: 'hidden', backgroundColor: paper.chip },
    tagBack: { color: dark ? '#F2C36B' : '#75500F', backgroundColor: dark ? '#3A2E12' : '#FBF0D9' },
    message: { ...med, fontSize: 14, lineHeight: 20, color: paper.ink, marginTop: 8 },
    meta: { ...med, fontSize: 13, lineHeight: 19, color: paper.muted, marginTop: 6 },
    note: { ...med, fontSize: 14, lineHeight: 20, color: paper.ink, marginTop: 8 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
    btn: { minHeight: 42, justifyContent: 'center', paddingHorizontal: 18, borderRadius: 999, backgroundColor: paper.chip },
    btnText: { ...bold, fontSize: 13.5, color: paper.ink },
    main: { backgroundColor: paper.ink },
    mainText: { color: paper.onInk },
    test: { alignSelf: 'center', marginTop: 24 },
    dim: { opacity: 0.5 },
  }
})
