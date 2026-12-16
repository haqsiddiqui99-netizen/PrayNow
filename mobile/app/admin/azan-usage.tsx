import { Redirect } from 'expo-router'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useTheme } from '@/src/context/ThemeContext'
import { fetchAzanUsage, type AzanUsageReport } from '@/src/services/api'
import { makeAdminStyles } from '@/src/utils/adminTheme'
import { isAppAdmin } from '@/src/utils/roles'
import { timeAgo } from '@/src/utils/timeAgo'

const PERIODS = [
  { days: 7, label: 'Last 7 days' },
  { days: 30, label: 'Last 30 days' },
  { days: 90, label: 'Last 90 days' },
]

type Tab = 'mosques' | 'people'

/** 135 -> "2h 15m", 42 -> "42 min" */
function fmt(minutes: number) {
  const m = Math.round(minutes)
  if (minutes > 0 && m === 0) return '<1 min'
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const r = m % 60
  return r ? `${h}h ${r}m` : `${h}h`
}

const num = (n: number) => Math.round(n).toLocaleString('en-IN')

export default function AzanUsageScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { user } = useAuth()
  const [days, setDays] = useState(30)
  const [tab, setTab] = useState<Tab>('mosques')
  const [query, setQuery] = useState('')
  const [report, setReport] = useState<AzanUsageReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      setReport(await fetchAzanUsage(days))
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load azan usage')
    } finally {
      setLoading(false)
    }
  }, [days])

  useEffect(() => {
    setLoading(true)
    void load()
  }, [load])

  const q = query.trim().toLowerCase()
  const mosques = useMemo(
    () => (report?.mosques ?? []).filter((m) => !q || `${m.name} ${m.city} ${m.area}`.toLowerCase().includes(q)),
    [report, q],
  )
  const people = useMemo(
    () => (report?.people ?? []).filter((p) => !q || `${p.name} ${p.mobile} ${p.mosques.join(' ')}`.toLowerCase().includes(q)),
    [report, q],
  )

  if (!isAppAdmin(user)) return <Redirect href="/admin" />

  const card = (label: string, value: string, hint: string) => (
    <View style={styles.statCard}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statHint}>{hint}</Text>
    </View>
  )

  const maxDay = Math.max(1, ...(report?.daily ?? []).map((d) => d.broadcast + d.listen))
  const monthUsed = report?.agora.monthMinutes ?? 0
  const free = report?.agora.freeMinutes ?? 10000
  const monthPct = Math.min(100, (monthUsed / free) * 100)

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} />}>
      <View style={styles.inner}>
        <Text style={styles.lead}>
          Agora charges for every minute a person is in a live azan channel, so the broadcaster and each listener add up. Use these numbers to plan how many minutes to buy.
        </Text>
        {error ? <Text style={styles.error}>{error}</Text> : null}

        <View style={styles.chips}>
          {PERIODS.map((p) => (
            <Pressable key={p.days} onPress={() => setDays(p.days)} style={[styles.chip, days === p.days && styles.chipOn]}>
              <Text style={[styles.chipText, days === p.days && styles.chipTextOn]}>{p.label}</Text>
            </Pressable>
          ))}
        </View>

        {report ? (
          <>
            <View style={styles.statGrid}>
              {card('Total minutes', num(report.totals.totalMinutes), 'broadcast + listening')}
              {card('Broadcast', num(report.totals.broadcastMinutes), `${report.totals.sessions} live azans`)}
              {card('Listening', num(report.totals.listenMinutes), `${report.totals.listens} listens`)}
              {card('Listeners', num(report.totals.uniqueListeners), 'different people or devices')}
            </View>

            <View style={styles.panel}>
              <Text style={styles.panelTitle}>This month so far</Text>
              <Text style={styles.big}>
                {num(monthUsed)} <Text style={styles.bigUnit}>of {num(free)} free minutes</Text>
              </Text>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${monthPct}%` }]} />
              </View>
              <Text style={styles.statHint}>
                {monthUsed > free
                  ? `About ${num(monthUsed - free)} minutes over the free allowance, roughly $${report.agora.estimatedMonthCostUsd.toFixed(2)} at $${report.agora.usdPer1000} per 1,000 minutes.`
                  : `${num(free - monthUsed)} free minutes left this month.`}{' '}
                Free allowance and rate are Agora's usual audio terms; check your own Agora plan.
              </Text>
            </View>

            {report.daily.length > 0 ? (
              <View style={styles.panel}>
                <Text style={styles.panelTitle}>Minutes per day</Text>
                <View style={styles.bars}>
                  {report.daily.slice(-30).map((d) => {
                    const total = d.broadcast + d.listen
                    return (
                      <View key={d.day} style={styles.barCol}>
                        <View style={[styles.bar, { height: Math.max(3, (total / maxDay) * 70) }]} />
                      </View>
                    )
                  })}
                </View>
                <Text style={styles.statHint}>Busiest day: {fmt(maxDay === 1 ? 0 : maxDay)}</Text>
              </View>
            ) : null}
          </>
        ) : loading ? (
          <ActivityIndicator color={paper.ink} style={styles.spinner} />
        ) : null}

        <View style={styles.chips}>
          <Pressable onPress={() => setTab('mosques')} style={[styles.chip, tab === 'mosques' && styles.chipOn]}>
            <Text style={[styles.chipText, tab === 'mosques' && styles.chipTextOn]}>By mosque</Text>
          </Pressable>
          <Pressable onPress={() => setTab('people')} style={[styles.chip, tab === 'people' && styles.chipOn]}>
            <Text style={[styles.chipText, tab === 'people' && styles.chipTextOn]}>By user</Text>
          </Pressable>
        </View>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={tab === 'mosques' ? 'Search mosque or city' : 'Search name, mobile or mosque'}
          placeholderTextColor={paper.faint}
          style={styles.search}
        />

        {tab === 'mosques'
          ? mosques.map((m) => (
              <View key={m.mosqueId} style={styles.row}>
                <View style={styles.rowHead}>
                  <Text style={styles.rowName} numberOfLines={2}>{m.name}</Text>
                  <Text style={styles.rowTotal}>{fmt(m.totalMinutes)}</Text>
                </View>
                <Text style={styles.rowMeta}>
                  {[m.area, m.city].filter(Boolean).join(', ')}
                  {m.lastAt ? ` · last live ${timeAgo(m.lastAt)}` : ''}
                </Text>
                <View style={styles.metrics}>
                  <Metric styles={styles} value={String(m.sessions)} label="live azans" />
                  <Metric styles={styles} value={fmt(m.broadcastMinutes)} label="broadcast" />
                  <Metric styles={styles} value={fmt(m.listenMinutes)} label="listening" />
                  <Metric styles={styles} value={String(m.uniqueListeners)} label="listeners" />
                </View>
              </View>
            ))
          : people.map((p) => (
              <View key={p.userId ?? 'guest'} style={styles.row}>
                <View style={styles.rowHead}>
                  <Text style={styles.rowName} numberOfLines={2}>{p.name}</Text>
                  <Text style={styles.rowTotal}>{fmt(p.totalMinutes)}</Text>
                </View>
                <Text style={styles.rowMeta}>
                  {[p.mobile, p.role === 'guest' ? 'people without an account, all together' : p.role.replace('_', ' ')].filter(Boolean).join(' · ')}
                  {p.lastAt ? ` · last ${timeAgo(p.lastAt)}` : ''}
                </Text>
                {p.mosques.length ? <Text style={styles.rowMeta}>{p.mosques.join(', ')}</Text> : null}
                <View style={styles.metrics}>
                  <Metric styles={styles} value={String(p.sessions)} label="azans broadcast" />
                  <Metric styles={styles} value={fmt(p.broadcastMinutes)} label="broadcast" />
                  <Metric styles={styles} value={String(p.listens)} label="listens" />
                  <Metric styles={styles} value={fmt(p.listenMinutes)} label="listening" />
                </View>
              </View>
            ))}
        {!loading && (tab === 'mosques' ? mosques : people).length === 0 ? (
          <Text style={styles.empty}>No azan activity in this period.</Text>
        ) : null}
      </View>
    </ScrollView>
  )
}

function Metric({ styles, value, label }: { styles: ReturnType<typeof useStyles>; value: string; label: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricValue}>{value}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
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
    lead: { ...med, fontSize: 13, color: paper.muted, lineHeight: 19, marginBottom: 12, marginHorizontal: 4 },
    error: { ...bold, color: '#B3261E', marginBottom: 10 },
    spinner: { marginVertical: 20 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10, marginTop: 4 },
    chip: { borderRadius: 999, borderWidth: 1, borderColor: paper.line, backgroundColor: paper.card, paddingHorizontal: 13, paddingVertical: 7 },
    chipOn: { backgroundColor: paper.ink, borderColor: paper.ink },
    chipText: { ...bold, fontSize: 12.5, color: paper.muted },
    chipTextOn: { color: paper.onInk },
    statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    statCard: { flexGrow: 1, flexBasis: '45%', backgroundColor: paper.card, borderRadius: 20, borderWidth: 1, borderColor: paper.line, padding: 14 },
    statLabel: { ...bold, fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase', color: paper.muted },
    statValue: { fontFamily: 'Newsreader_600SemiBold', fontSize: 34, color: paper.ink, marginTop: 4 },
    statHint: { ...med, fontSize: 12, color: paper.muted, marginTop: 4, lineHeight: 17 },
    panel: { backgroundColor: paper.card, borderRadius: 20, borderWidth: 1, borderColor: paper.line, padding: 14, marginTop: 10 },
    panelTitle: { ...bold, fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase', color: paper.muted },
    big: { fontFamily: 'Newsreader_600SemiBold', fontSize: 30, color: paper.ink, marginTop: 4 },
    bigUnit: { ...med, fontSize: 13, color: paper.muted },
    track: { height: 8, borderRadius: 4, backgroundColor: paper.chip, marginVertical: 8, overflow: 'hidden' },
    fill: { height: 8, borderRadius: 4, backgroundColor: paper.ink },
    bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 76, marginTop: 10 },
    barCol: { flex: 1, justifyContent: 'flex-end' },
    bar: { backgroundColor: paper.ink, borderRadius: 3, width: '100%' },
    search: {
      borderWidth: 1, borderColor: paper.line, borderRadius: 16, backgroundColor: paper.card, color: paper.ink,
      paddingHorizontal: 14, paddingVertical: 11, marginBottom: 10, ...med, fontSize: 14,
    },
    empty: { ...med, color: paper.muted, textAlign: 'center', paddingVertical: 24 },
    row: { backgroundColor: paper.card, borderRadius: 20, borderWidth: 1, borderColor: paper.line, padding: 14, marginBottom: 10 },
    rowHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
    rowName: { ...bold, fontSize: 15, color: paper.ink, flex: 1 },
    rowTotal: { fontFamily: 'Newsreader_600SemiBold', fontSize: 20, color: paper.ink },
    rowMeta: { ...med, fontSize: 12.5, color: paper.muted, marginTop: 2 },
    metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
    metric: { minWidth: 70, flexGrow: 1, backgroundColor: paper.chip, borderRadius: 12, paddingVertical: 8, alignItems: 'center' },
    metricValue: { ...bold, fontSize: 15, color: paper.ink },
    metricLabel: { ...med, fontSize: 10.5, color: paper.muted, marginTop: 1 },
  }
})
