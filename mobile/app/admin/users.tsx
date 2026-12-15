import { Ionicons } from '@expo/vector-icons'
import { Redirect, useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useDeferredValue, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useTheme } from '@/src/context/ThemeContext'
import { fetchAppUsers, fetchAppUserSummary, type AppUserRow, type AppUserSummary } from '@/src/services/api'
import { makeAdminStyles } from '@/src/utils/adminTheme'
import { isAppAdmin } from '@/src/utils/roles'
import { timeAgo } from '@/src/utils/timeAgo'

const PAGE = 30

const ROLE_LABEL: Record<string, string> = { app_user: 'App user', mosque_manager: 'Mosque admin', admin: 'Owner' }

const STATUS_FILTERS = [
  { id: '', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'deactivated', label: 'Deactivated' },
]
const ACTIVITY_FILTERS = [
  { id: '', label: 'Any time' },
  { id: 'online', label: 'Online now' },
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This week' },
  { id: 'inactive', label: 'Inactive 30d+' },
  { id: 'never', label: 'Never opened' },
]
const ROLE_FILTERS = [
  { id: '', label: 'All roles' },
  { id: 'app_user', label: 'App users' },
  { id: 'mosque_manager', label: 'Mosque admins' },
  { id: 'admin', label: 'Owners' },
]
const PLAN_FILTERS = [
  { id: '', label: 'All plans' },
  { id: 'free', label: 'Free' },
  { id: 'premium', label: 'Premium' },
]

function initials(name: string) {
  const parts = name.split(/\s+/).filter(Boolean)
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] ?? '?').slice(0, 2)).toUpperCase()
}

export default function UsersDashboard() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const router = useRouter()
  const { user } = useAuth()
  const [summary, setSummary] = useState<AppUserSummary | null>(null)
  const [rows, setRows] = useState<AppUserRow[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [more, setMore] = useState(false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [activity, setActivity] = useState('')
  const [role, setRole] = useState('')
  const [plan, setPlan] = useState('')
  const [sort, setSort] = useState<'newest' | 'seen' | 'name'>('newest')
  const deferred = useDeferredValue(query)
  const seq = useRef(0)

  const loadSummary = useCallback(async () => {
    try {
      setSummary(await fetchAppUserSummary())
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load user numbers')
    }
  }, [])

  const loadList = useCallback(
    async (offset: number) => {
      const mine = ++seq.current
      if (offset === 0) setLoading(true)
      else setMore(true)
      try {
        const res = await fetchAppUsers({ search: deferred.trim(), status, activity, role, plan, sort, limit: PAGE, offset })
        if (mine !== seq.current) return
        setTotal(res.total)
        setRows((prev) => (offset === 0 ? res.users : [...prev, ...res.users]))
      } catch (e) {
        if (mine === seq.current) setError(e instanceof Error ? e.message : 'Could not load users')
      } finally {
        if (mine === seq.current) {
          setLoading(false)
          setMore(false)
        }
      }
    },
    [deferred, status, activity, role, plan, sort],
  )

  useEffect(() => {
    void loadList(0)
  }, [loadList])

  useFocusEffect(
    useCallback(() => {
      void loadSummary()
    }, [loadSummary]),
  )

  if (!isAppAdmin(user)) return <Redirect href="/admin" />

  const maxSignups = Math.max(1, ...(summary?.signups.perDay ?? []).map((d) => d.signups))
  const maxActivity = Math.max(1, summary?.total ?? 1)
  const activityRows = summary
    ? [
        ['Online now', summary.activity.onlineNow],
        ['Active today', summary.activity.today],
        ['Active this week', summary.activity.week],
        ['Active this month', summary.activity.month],
        ['Inactive (30 days+)', summary.activity.inactive],
      ]
    : []

  const chips = (items: Array<{ id: string; label: string }>, value: string, set: (v: string) => void) => (
    <View style={styles.chips}>
      {items.map((c) => (
        <Pressable key={c.id || 'all'} onPress={() => set(c.id)} style={[styles.chip, value === c.id && styles.chipOn]}>
          <Text style={[styles.chipText, value === c.id && styles.chipTextOn]}>{c.label}</Text>
        </Pressable>
      ))}
    </View>
  )

  const card = (label: string, value: number | string, hint?: string) => (
    <View style={styles.statCard}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
      {hint ? <Text style={styles.statHint}>{hint}</Text> : null}
    </View>
  )

  const dot = (a: AppUserRow['activity']) =>
    a === 'online' ? '#2E9E6B' : a === 'recent' ? paper.ink : a === 'inactive' ? '#C98A1B' : paper.faint

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => { void loadSummary(); void loadList(0) }} />}>
      <View style={styles.inner}>
        <Text style={styles.lead}>Everyone who has an account in PrayNow: who is using the app, who has gone quiet, and who has left.</Text>
        {error ? <Text style={styles.error}>{error}</Text> : null}

        {summary ? (
          <>
            <View style={styles.statGrid}>
              {card('Total users', summary.total, `${summary.signups.week} joined this week`)}
              {card('Online now', summary.activity.onlineNow, 'last 5 minutes')}
              {card('Active today', summary.activity.today, `${summary.activity.week} this week`)}
              {card('New today', summary.signups.today, `${summary.signups.month} in 30 days`)}
            </View>

            <Text style={styles.section}>Accounts</Text>
            <View style={styles.panel}>
              <View style={styles.splitBar}>
                <View style={{ flex: Math.max(summary.accounts.active, 0.0001), backgroundColor: paper.ink }} />
                <View style={{ flex: Math.max(summary.accounts.deactivated, 0.0001), backgroundColor: '#C98A1B' }} />
                <View style={{ flex: Math.max(summary.accounts.deleted, 0.0001), backgroundColor: paper.faint }} />
              </View>
              <View style={styles.legendRow}>
                <Legend color={paper.ink} label="Active" value={summary.accounts.active} />
                <Legend color="#C98A1B" label="Deactivated" value={summary.accounts.deactivated} />
                <Legend color={paper.faint} label="Deleted" value={summary.accounts.deleted} />
              </View>
              <Text style={styles.note}>
                Deleted accounts are gone for good and only counted here ({summary.accounts.deleted30d} in the last 30 days).
              </Text>
            </View>

            <Text style={styles.section}>Activity</Text>
            <View style={styles.panel}>
              {activityRows.map(([label, value]) => (
                <View key={label as string} style={styles.barRow}>
                  <Text style={styles.barLabel}>{label}</Text>
                  <View style={styles.barTrack}>
                    <View style={[styles.barFill, { width: `${Math.max(2, ((value as number) / maxActivity) * 100)}%` }]} />
                  </View>
                  <Text style={styles.barValue}>{value}</Text>
                </View>
              ))}
              {summary.activity.neverOpened > 0 ? (
                <Text style={styles.note}>
                  {summary.activity.neverOpened} account{summary.activity.neverOpened === 1 ? '' : 's'} have no activity recorded yet. Activity is recorded from the first time they open this version of the app.
                </Text>
              ) : null}
            </View>

            <Text style={styles.section}>New sign-ups, last 14 days</Text>
            <View style={styles.panel}>
              <View style={styles.spark}>
                {summary.signups.perDay.map((d) => (
                  <View key={d.date} style={styles.sparkCol}>
                    <View style={[styles.sparkBar, { height: Math.max(3, (d.signups / maxSignups) * 64) }]} />
                    <Text style={styles.sparkDay}>{d.date.slice(8)}</Text>
                  </View>
                ))}
              </View>
            </View>

            <View style={styles.twoCol}>
              <View style={[styles.panel, styles.col]}>
                <Text style={styles.panelTitle}>Who they are</Text>
                <Line label="App users" value={summary.roles.appUsers} />
                <Line label="Mosque admins" value={summary.roles.managers} />
                <Line label="Owners" value={summary.roles.admins} />
              </View>
              <View style={[styles.panel, styles.col]}>
                <Text style={styles.panelTitle}>Engagement</Text>
                <Line label="Follow a mosque" value={summary.engagement.followingMosques} />
                <Line label="Notifications on" value={summary.engagement.pushEnabled} />
                {summary.platforms.map((p) => (
                  <Line key={p.platform} label={`On ${p.platform}`} value={p.users} />
                ))}
              </View>
            </View>

            <View style={styles.panel}>
              <Text style={styles.panelTitle}>Plans</Text>
              <Line label="Free" value={summary.plans.free} />
              <Line label="Premium" value={summary.plans.premium} />
              <Text style={styles.note}>
                Everyone is on Free today. When you start charging, set a user to Premium (with an end date) from their profile, and the numbers here become your paying-user count.
              </Text>
            </View>
          </>
        ) : !error ? (
          <ActivityIndicator color={paper.ink} style={styles.spinner} />
        ) : null}

        <Text style={styles.section}>All users ({total})</Text>
        <View style={styles.search}>
          <Ionicons name="search" size={18} color={paper.faint} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search by name or mobile number"
            placeholderTextColor={paper.faint}
            style={styles.searchInput}
            autoCorrect={false}
            autoCapitalize="none"
          />
          {query ? (
            <Pressable onPress={() => setQuery('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={paper.faint} />
            </Pressable>
          ) : null}
        </View>
        {chips(STATUS_FILTERS, status, setStatus)}
        {chips(ACTIVITY_FILTERS, activity, setActivity)}
        {chips(ROLE_FILTERS, role, setRole)}
        {chips(PLAN_FILTERS, plan, setPlan)}
        <View style={styles.sortRow}>
          <Text style={styles.sortLabel}>Sort</Text>
          {chips(
            [
              { id: 'newest', label: 'Newest' },
              { id: 'seen', label: 'Last seen' },
              { id: 'name', label: 'Name' },
            ],
            sort,
            (v) => setSort(v as 'newest' | 'seen' | 'name'),
          )}
        </View>

        {loading ? <ActivityIndicator color={paper.ink} style={styles.spinner} /> : null}
        {!loading && rows.length === 0 ? <Text style={styles.empty}>No users match.</Text> : null}
        {rows.length > 0 ? (
          <View style={styles.list}>
            {rows.map((u, i) => (
              <Pressable
                key={u.id}
                style={({ pressed }) => [styles.row, i > 0 && styles.rowBorder, pressed && styles.pressed]}
                onPress={() => router.push({ pathname: '/admin/user/[id]', params: { id: u.id } })}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{initials(u.name)}</Text>
                  <View style={[styles.presence, { backgroundColor: dot(u.activity) }]} />
                </View>
                <View style={styles.rowText}>
                  <Text style={styles.name} numberOfLines={1}>{u.name}</Text>
                  <Text style={styles.meta} numberOfLines={1}>
                    {[u.mobile, ROLE_LABEL[u.role]].filter(Boolean).join(' · ')}
                  </Text>
                  <Text style={styles.meta} numberOfLines={1}>
                    {u.activity === 'online' ? 'Online now' : `Seen ${timeAgo(u.lastSeenAt, 'never')}`}
                  </Text>
                </View>
                <View style={styles.tags}>
                  {u.status === 'deactivated' ? <Text style={[styles.tag, styles.tagWarn]}>Deactivated</Text> : null}
                  {u.plan === 'premium' ? <Text style={[styles.tag, styles.tagInk]}>Premium</Text> : null}
                </View>
                <Ionicons name="chevron-forward" size={18} color={paper.faint} />
              </Pressable>
            ))}
            {rows.length < total ? (
              <Pressable style={[styles.more, styles.rowBorder]} disabled={more} onPress={() => void loadList(rows.length)}>
                {more ? <ActivityIndicator color={paper.ink} /> : <Text style={styles.moreText}>Show more ({total - rows.length})</Text>}
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </ScrollView>
  )
}

function Legend({ color, label, value }: { color: string; label: string; value: number }) {
  const styles = useStyles()
  return (
    <View style={styles.legend}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
      <Text style={styles.legendValue}>{value}</Text>
    </View>
  )
}

function Line({ label, value }: { label: string; value: number }) {
  const styles = useStyles()
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  )
}

const useStyles = makeAdminStyles(({ mode }) => {
  const paper = paperColors(mode)
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  const med = { fontFamily: 'Figtree_500Medium' } as const
  return {
    page: { flex: 1, backgroundColor: paper.page },
    content: { padding: 16, paddingBottom: 48 },
    inner: { width: '100%', maxWidth: 880, alignSelf: 'center' },
    lead: { ...med, fontSize: 13, color: paper.muted, lineHeight: 19, marginBottom: 14, marginHorizontal: 4 },
    error: { ...bold, color: '#B3261E', marginBottom: 10 },
    spinner: { marginVertical: 20 },
    statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    statCard: { flexGrow: 1, flexBasis: '45%', backgroundColor: paper.card, borderRadius: 20, borderWidth: 1, borderColor: paper.line, padding: 14 },
    statLabel: { ...bold, fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase', color: paper.muted },
    statValue: { fontFamily: 'Newsreader_600SemiBold', fontSize: 34, color: paper.ink, marginTop: 4 },
    statHint: { ...med, fontSize: 12, color: paper.muted, marginTop: 2 },
    section: { ...bold, fontSize: 12, letterSpacing: 0.7, textTransform: 'uppercase', color: paper.muted, marginTop: 22, marginBottom: 8, marginHorizontal: 4 },
    panel: { backgroundColor: paper.card, borderRadius: 20, borderWidth: 1, borderColor: paper.line, padding: 14, marginBottom: 10 },
    panelTitle: { ...bold, fontSize: 13, color: paper.ink, marginBottom: 8 },
    note: { ...med, fontSize: 12, color: paper.muted, lineHeight: 17, marginTop: 10 },
    splitBar: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', gap: 2 },
    legendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginTop: 12 },
    legend: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    legendDot: { width: 9, height: 9, borderRadius: 5 },
    legendText: { ...med, fontSize: 13, color: paper.muted },
    legendValue: { ...bold, fontSize: 13, color: paper.ink },
    barRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
    barLabel: { ...med, width: 128, fontSize: 12.5, color: paper.ink },
    barTrack: { flex: 1, height: 12, borderRadius: 6, backgroundColor: paper.chip, overflow: 'hidden' },
    barFill: { height: 12, borderRadius: 6, backgroundColor: paper.ink },
    barValue: { ...bold, width: 36, textAlign: 'right', fontSize: 13, color: paper.ink },
    spark: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', height: 88 },
    sparkCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
    sparkBar: { width: '55%', borderRadius: 4, backgroundColor: paper.ink },
    sparkDay: { ...med, fontSize: 10, color: paper.muted },
    twoCol: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    col: { flexGrow: 1, flexBasis: '45%', marginBottom: 0 },
    line: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
    lineLabel: { ...med, fontSize: 13, color: paper.muted, textTransform: 'capitalize' },
    lineValue: { ...bold, fontSize: 13, color: paper.ink },
    search: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 16, paddingHorizontal: 14, marginBottom: 10 },
    searchInput: { flex: 1, paddingVertical: 12, fontSize: 14, ...med, color: paper.ink, outlineStyle: 'none' } as never,
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
    chip: { borderRadius: 999, borderWidth: 1, borderColor: paper.line, backgroundColor: paper.card, paddingHorizontal: 13, paddingVertical: 7 },
    chipOn: { backgroundColor: paper.ink, borderColor: paper.ink },
    chipText: { ...bold, fontSize: 12.5, color: paper.muted },
    chipTextOn: { color: paper.onInk },
    sortRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    sortLabel: { ...bold, fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase', color: paper.muted, marginBottom: 8 },
    empty: { ...med, color: paper.muted, textAlign: 'center', paddingVertical: 28 },
    list: { backgroundColor: paper.card, borderRadius: 20, borderWidth: 1, borderColor: paper.line, overflow: 'hidden', marginTop: 4 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
    rowBorder: { borderTopWidth: 1, borderTopColor: paper.line },
    pressed: { opacity: 0.7 },
    avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: paper.chip, alignItems: 'center', justifyContent: 'center' },
    avatarText: { ...bold, fontSize: 14, color: paper.ink },
    presence: { position: 'absolute', right: -1, bottom: -1, width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: paper.card },
    rowText: { flex: 1 },
    name: { ...bold, fontSize: 14.5, color: paper.ink },
    meta: { ...med, fontSize: 12, color: paper.muted, marginTop: 1 },
    tags: { gap: 4, alignItems: 'flex-end' },
    tag: { ...bold, fontSize: 10.5, overflow: 'hidden', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
    tagWarn: { color: '#8A5A00', backgroundColor: '#FBEFD5' },
    tagInk: { color: paper.onInk, backgroundColor: paper.ink },
    more: { alignItems: 'center', paddingVertical: 14 },
    moreText: { ...bold, fontSize: 13, color: paper.ink },
  }
})
