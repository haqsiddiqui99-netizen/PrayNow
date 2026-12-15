import { Ionicons } from '@expo/vector-icons'
import { Redirect } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Linking, Platform, Pressable, RefreshControl, ScrollView, Share, Text, View } from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useTheme } from '@/src/context/ThemeContext'
import {
  fetchHalalEnquiries,
  fetchHalalLeadReport,
  updateHalalEnquiry,
  type EnquiryStatus,
  type HalalEnquiry,
  type HalalLeadReport,
  type HalalLeadRow,
} from '@/src/services/api'
import { makeAdminStyles } from '@/src/utils/adminTheme'
import { isAppAdmin } from '@/src/utils/roles'
import { timeAgo } from '@/src/utils/timeAgo'

const PERIODS = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
]

const STATUSES: Array<{ id: EnquiryStatus; label: string }> = [
  { id: 'new', label: 'New' },
  { id: 'sent', label: 'Sent to business' },
  { id: 'quoted', label: 'Quoted' },
  { id: 'booked', label: 'Booked' },
  { id: 'lost', label: 'Lost' },
]

function digitsForWhatsapp(raw: string) {
  const d = raw.replace(/\D/g, '')
  if (d.length === 10) return `91${d}`
  if (d.length === 11 && d.startsWith('0')) return `91${d.slice(1)}`
  return d
}

async function shareText(message: string) {
  if (Platform.OS === 'web') {
    try {
      await navigator.clipboard.writeText(message)
      showToast('Report copied')
    } catch {
      window.prompt('Copy this report', message)
    }
    return
  }
  await Share.share({ message })
}

function reportText(r: HalalLeadRow, days: number) {
  const taps = r.calls + r.whatsapps + r.websites + r.directions + r.otherTaps
  return [
    `PrayNow report for ${r.name} (last ${days} days)`,
    `• People who viewed your listing: ${r.views}`,
    `• People who tapped to reach you: ${r.reached} (${taps} taps: ${r.calls} calls, ${r.whatsapps} WhatsApp, ${r.directions} directions, ${r.websites} website)`,
    `• Saved your listing: ${r.saves}`,
    `• Quote enquiries sent to you: ${r.enquiries}${r.booked ? `, ${r.booked} booked` : ''}`,
  ].join('\n')
}

export default function HalalLeadsScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { user } = useAuth()
  const [days, setDays] = useState(30)
  const [report, setReport] = useState<HalalLeadReport | null>(null)
  const [enquiries, setEnquiries] = useState<HalalEnquiry[]>([])
  const [filter, setFilter] = useState<'' | EnquiryStatus>('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const [r, e] = await Promise.all([fetchHalalLeadReport(days), fetchHalalEnquiries({ status: filter })])
      setReport(r)
      setEnquiries(e)
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load leads')
    } finally {
      setLoading(false)
    }
  }, [days, filter])

  useEffect(() => {
    setLoading(true)
    void load()
  }, [load])

  if (!isAppAdmin(user)) return <Redirect href="/admin" />

  const setStatus = async (e: HalalEnquiry, status: EnquiryStatus) => {
    try {
      await updateHalalEnquiry(e.id, { status })
      setEnquiries((prev) => prev.map((x) => (x.id === e.id ? { ...x, status } : x)))
      void fetchHalalLeadReport(days).then(setReport).catch(() => {})
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update')
    }
  }

  const sendToBusiness = async (e: HalalEnquiry) => {
    const number = digitsForWhatsapp(e.listingWhatsapp || e.listingPhone)
    const text = [
      `New enquiry from PrayNow for ${e.listingName}`,
      `Name: ${e.name}`,
      `Mobile: ${e.mobile}`,
      e.groupSize ? `People travelling: ${e.groupSize}` : '',
      e.travelWhen ? `When: ${e.travelWhen}` : '',
      e.message ? `Note: ${e.message}` : '',
    ].filter(Boolean).join('\n')
    if (!number) return setError('This business has no phone or WhatsApp number')
    await Linking.openURL(`https://wa.me/${number}?text=${encodeURIComponent(text)}`)
    if (e.status === 'new') void setStatus(e, 'sent')
  }

  const card = (label: string, value: number, hint: string) => (
    <View style={styles.statCard}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statHint}>{hint}</Text>
    </View>
  )

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} />}>
      <View style={styles.inner}>
        <Text style={styles.lead}>
          What the app has sent to Halal and Hajj & Umrah businesses. Taps are counted once per person per day, so the numbers are people, not repeats.
        </Text>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <View style={styles.chips}>
          {PERIODS.map((p) => (
            <Pressable key={p.days} onPress={() => setDays(p.days)} style={[styles.chip, days === p.days && styles.chipOn]}>
              <Text style={[styles.chipText, days === p.days && styles.chipTextOn]}>Last {p.label}</Text>
            </Pressable>
          ))}
        </View>

        {report ? (
          <View style={styles.statGrid}>
            {card('Viewed', report.totals.views, 'opened a listing')}
            {card('Reached out', report.totals.reached, 'tapped call, WhatsApp, directions or website')}
            {card('Enquiries', report.totals.enquiries, 'asked for a quote')}
            {card('Booked', report.totals.booked, 'marked booked by you')}
          </View>
        ) : loading ? (
          <ActivityIndicator color={paper.ink} style={styles.spinner} />
        ) : null}

        <Text style={styles.section}>Quote enquiries</Text>
        <View style={styles.chips}>
          {[{ id: '' as const, label: 'All' }, ...STATUSES].map((s) => (
            <Pressable key={s.id || 'all'} onPress={() => setFilter(s.id)} style={[styles.chip, filter === s.id && styles.chipOn]}>
              <Text style={[styles.chipText, filter === s.id && styles.chipTextOn]}>{s.label}</Text>
            </Pressable>
          ))}
        </View>
        {enquiries.length === 0 && !loading ? <Text style={styles.empty}>No enquiries here yet.</Text> : null}
        {enquiries.map((e) => (
          <View key={e.id} style={styles.enq}>
            <View style={styles.enqHead}>
              <Text style={styles.enqBiz}>{e.listingName}</Text>
              <Text style={styles.enqTime}>{timeAgo(e.createdAt)}</Text>
            </View>
            <Text style={styles.enqName}>{e.name} · {e.mobile}</Text>
            <Text style={styles.enqMeta}>
              {[e.groupSize ? `${e.groupSize} people` : '', e.travelWhen].filter(Boolean).join(' · ') || 'No trip details'}
            </Text>
            {e.message ? <Text style={styles.enqMsg}>{e.message}</Text> : null}
            <View style={styles.enqActions}>
              <Pressable style={styles.btn} onPress={() => void sendToBusiness(e)}>
                <Ionicons name="logo-whatsapp" size={15} color={paper.onInk} />
                <Text style={styles.btnText}>Send to business</Text>
              </Pressable>
              <Pressable style={styles.btnGhost} onPress={() => void Linking.openURL(`tel:${e.mobile}`)}>
                <Ionicons name="call-outline" size={15} color={paper.ink} />
                <Text style={styles.btnGhostText}>Call person</Text>
              </Pressable>
            </View>
            <View style={styles.chips}>
              {STATUSES.map((s) => (
                <Pressable key={s.id} onPress={() => void setStatus(e, s.id)} style={[styles.miniChip, e.status === s.id && styles.chipOn]}>
                  <Text style={[styles.miniText, e.status === s.id && styles.chipTextOn]}>{s.label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ))}

        <Text style={styles.section}>By business</Text>
        {report && report.listings.length === 0 ? <Text style={styles.empty}>No activity in this period.</Text> : null}
        {report?.listings.map((r) => (
          <View key={r.id} style={styles.biz}>
            <View style={styles.bizHead}>
              <View style={{ flex: 1 }}>
                <Text style={styles.enqBiz}>{r.name}</Text>
                <Text style={styles.enqMeta}>{[r.city, r.featured ? 'Featured' : ''].filter(Boolean).join(' · ')}</Text>
              </View>
              <Pressable style={styles.btnGhost} onPress={() => void shareText(reportText(r, report.days))}>
                <Ionicons name="share-outline" size={15} color={paper.ink} />
                <Text style={styles.btnGhostText}>Share report</Text>
              </Pressable>
            </View>
            <View style={styles.metrics}>
              <Metric label="Viewed" value={r.views} />
              <Metric label="Reached" value={r.reached} />
              <Metric label="Calls" value={r.calls} />
              <Metric label="WhatsApp" value={r.whatsapps} />
              <Metric label="Directions" value={r.directions} />
              <Metric label="Enquiries" value={r.enquiries} />
              <Metric label="Booked" value={r.booked} />
            </View>
          </View>
        ))}
      </View>
    </ScrollView>
  )
}

function Metric({ label, value }: { label: string; value: number }) {
  const styles = useStyles()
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
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
    chip: { borderRadius: 999, borderWidth: 1, borderColor: paper.line, backgroundColor: paper.card, paddingHorizontal: 13, paddingVertical: 7 },
    chipOn: { backgroundColor: paper.ink, borderColor: paper.ink },
    chipText: { ...bold, fontSize: 12.5, color: paper.muted },
    chipTextOn: { color: paper.onInk },
    miniChip: { borderRadius: 999, borderWidth: 1, borderColor: paper.line, paddingHorizontal: 10, paddingVertical: 5 },
    miniText: { ...bold, fontSize: 11, color: paper.muted },
    statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    statCard: { flexGrow: 1, flexBasis: '45%', backgroundColor: paper.card, borderRadius: 20, borderWidth: 1, borderColor: paper.line, padding: 14 },
    statLabel: { ...bold, fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase', color: paper.muted },
    statValue: { fontFamily: 'Newsreader_600SemiBold', fontSize: 34, color: paper.ink, marginTop: 4 },
    statHint: { ...med, fontSize: 12, color: paper.muted, marginTop: 2 },
    section: { ...bold, fontSize: 12, letterSpacing: 0.7, textTransform: 'uppercase', color: paper.muted, marginTop: 22, marginBottom: 8, marginHorizontal: 4 },
    empty: { ...med, color: paper.muted, textAlign: 'center', paddingVertical: 24 },
    enq: { backgroundColor: paper.card, borderRadius: 20, borderWidth: 1, borderColor: paper.line, padding: 14, marginBottom: 10 },
    enqHead: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
    enqBiz: { ...bold, fontSize: 14.5, color: paper.ink },
    enqTime: { ...med, fontSize: 12, color: paper.muted },
    enqName: { ...bold, fontSize: 14, color: paper.ink, marginTop: 6 },
    enqMeta: { ...med, fontSize: 12.5, color: paper.muted, marginTop: 2 },
    enqMsg: { ...med, fontSize: 13, color: paper.ink, marginTop: 6, lineHeight: 18 },
    enqActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 10 },
    btn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: paper.ink, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9 },
    btnText: { ...bold, fontSize: 12.5, color: paper.onInk },
    btnGhost: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: paper.line, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9 },
    btnGhostText: { ...bold, fontSize: 12.5, color: paper.ink },
    biz: { backgroundColor: paper.card, borderRadius: 20, borderWidth: 1, borderColor: paper.line, padding: 14, marginBottom: 10 },
    bizHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
    metric: { minWidth: 70, flexGrow: 1, backgroundColor: paper.chip, borderRadius: 12, paddingVertical: 8, alignItems: 'center' },
    metricValue: { ...bold, fontSize: 17, color: paper.ink },
    metricLabel: { ...med, fontSize: 10.5, color: paper.muted, marginTop: 1 },
  }
})
