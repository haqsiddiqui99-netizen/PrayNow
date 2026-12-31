import { Ionicons } from '@expo/vector-icons'
import { Redirect, useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { radius } from '@/src/constants/theme'
import { useTheme } from '@/src/context/ThemeContext'
import { makeAdminStyles } from '@/src/utils/adminTheme'
import { fetchProblems } from '@/src/services/problems'
import { fetchTimeReports } from '@/src/services/boardTimes'
import { fetchPins } from '@/src/services/mosquePins'
import { fetchAdminCorrections, fetchAdminMosqueRequests, fetchFeedback, fetchManagerMosques } from '@/src/services/api'
import { fetchDonationOverview } from '@/src/services/donations'
import { fetchCertificates } from '@/src/services/certificates'
import { fetchPasswordResets } from '@/src/services/passwordReset'
import type { Mosque } from '@/src/types'
import { isPlainSunni, madhabIdOf, MOSQUE_MADHAB_OPTIONS, mosqueSchoolLabel } from '@/src/utils/mosqueSort'
import { isAppAdmin, isMosqueAdmin } from '@/src/utils/roles'

type Href =
  | '/admin/mosques'
  | '/admin/mosque-list'
  | '/admin/mosque-requests'
  | '/admin/corrections'
  | '/admin/feedback'
  | '/admin/password-resets'
  | '/admin/old-times'
  | '/admin/mosque-setup'
  | '/admin/certificates'
  | '/admin/daily-cards'
  | '/admin/app-problems'
  | '/admin/donations'
  | '/admin/managers'
  | '/admin/users'
  | '/admin/halal-leads'
  | '/admin/azan-usage'
  | '/admin/city'
  | '/admin/eid'
  | '/admin/my-mosques'

type Tone = 'success' | 'warning' | 'accent' | 'neutral'

interface Tile {
  title: string
  desc: string
  href: Href
  icon: keyof typeof Ionicons.glyphMap
  tone: Tone
  badge?: number | null
}

export default function AdminIndex() {
  const styles = useStyles()
  const { colors } = useTheme()
  const { user } = useAuth()
  const { t } = useLanguage()
  const router = useRouter()
  const [pendingRequests, setPendingRequests] = useState<number | null>(null)
  const [pendingFixes, setPendingFixes] = useState<number | null>(null)
  const [newFeedback, setNewFeedback] = useState<number | null>(null)
  const [problems, setProblems] = useState<number | null>(null)
  const [resets, setResets] = useState<number | null>(null)
  const [payDetails, setPayDetails] = useState<number | null>(null)
  const [certificates, setCertificates] = useState<number | null>(null)
  const [mosques, setMosques] = useState<Mosque[] | null>(null)

  const isOwner = isAppAdmin(user)

  useEffect(() => {
    if (!isOwner) return
    let alive = true
    fetchAdminMosqueRequests('pending')
      .then((rows) => alive && setPendingRequests(rows.length))
      .catch(() => {})
    fetchManagerMosques()
      .then((rows) => alive && setMosques(rows))
      .catch(() => {})
    // An older server has no pin or time reports.
    Promise.all([fetchAdminCorrections('unmanaged', 'pending'), fetchPins().catch(() => []), fetchTimeReports().catch(() => [])])
      .then(([rows, pins, times]) => alive && setPendingFixes(rows.length + pins.length + times.length))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [isOwner])

  // Counted again on every visit, so it is right after messages are marked done.
  useFocusEffect(
    useCallback(() => {
      if (!isOwner) return
      let alive = true
      fetchFeedback('new')
        .then((result) => alive && setNewFeedback(result.newCount))
        .catch(() => {})
      fetchProblems(false)
        .then((rows) => alive && setProblems(rows.length))
        .catch(() => {})
      fetchCertificates()
        .then((result) => alive && setCertificates(result.waiting.length))
        .catch(() => {})
      fetchPasswordResets()
        .then((result) => alive && setResets(result.waiting))
        .catch(() => {})
      fetchDonationOverview()
        .then((result) => alive && setPayDetails(result.review.length))
        .catch(() => {})
      return () => {
        alive = false
      }
    }, [isOwner]),
  )

  const schools = useMemo(() => {
    if (!mosques) return []
    const rows = MOSQUE_MADHAB_OPTIONS.filter((o) => o.id !== 'all').map((o) => ({
      label: mosqueSchoolLabel(o.label, t),
      count: mosques.filter((m) => madhabIdOf(m.sect || '') === o.id).length,
    }))
    rows.push({ label: t('maslak.sunni'), count: mosques.filter((m) => isPlainSunni(m.sect || '')).length })
    const known = rows.reduce((n, r) => n + r.count, 0)
    rows.push({ label: 'Not specified', count: Math.max(0, mosques.length - known) })
    return rows.filter((r) => r.count > 0).sort((a, b) => b.count - a.count)
  }, [mosques, t])

  if (isMosqueAdmin(user) && !isOwner) {
    return <Redirect href="/admin/my-mosques" />
  }
  if (!isOwner) {
    return <Redirect href="/(tabs)/more" />
  }

  const tone = (key: Tone) => {
    switch (key) {
      case 'success':
        return { bg: colors.successBg, fg: colors.successText }
      case 'warning':
        return { bg: colors.warningBg, fg: colors.warningText }
      case 'accent':
        return { bg: colors.primarySoft, fg: colors.primary }
      default:
        return { bg: colors.surface1, fg: colors.textSecondary }
    }
  }

  const review: Tile[] = [
    {
      title: t('owner.requests'),
      desc: t('owner.requestsDesc'),
      href: '/admin/mosque-requests',
      icon: 'file-tray-full-outline',
      tone: 'warning',
      badge: pendingRequests,
    },
    {
      title: t('correction.ownerTile'),
      desc: t('correction.ownerTileDesc'),
      href: '/admin/corrections',
      icon: 'flag-outline',
      tone: 'warning',
      badge: pendingFixes,
    },
    {
      title: 'Old times',
      desc: 'Mosques whose namaz times nobody checked in the last 30 days',
      href: '/admin/old-times',
      icon: 'time-outline',
      tone: 'warning',
    },
    {
      title: 'Mosques to complete',
      desc: 'Mosque pages that still miss times, facilities or the imam',
      href: '/admin/mosque-setup',
      icon: 'list-outline',
      tone: 'warning',
    },
    {
      title: 'Certificates',
      desc: 'Thank admins who looked after their namaz times for 30 days',
      href: '/admin/certificates',
      icon: 'ribbon-outline',
      tone: 'warning',
      badge: certificates,
    },
    {
      title: 'Password resets',
      desc: 'People who forgot their password and need a code from you',
      href: '/admin/password-resets',
      icon: 'key-outline',
      tone: 'warning',
      badge: resets,
    },
    {
      title: 'Feedback',
      desc: 'Problems, ideas and questions people send from Help and feedback',
      href: '/admin/feedback',
      icon: 'chatbubbles-outline',
      tone: 'warning',
      badge: newFeedback,
    },
    {
      title: 'App problems',
      desc: 'Pages that broke on people\'s phones',
      href: '/admin/app-problems',
      icon: 'bug-outline',
      tone: 'warning',
      badge: problems,
    },
    {
      title: 'Donations',
      desc: 'Approve where mosques collect money, and see the totals they confirmed',
      href: '/admin/donations',
      icon: 'heart-outline',
      tone: 'warning',
      badge: payDetails,
    },
  ]

  const manage: Tile[] = [
    { title: t('owner.mosquesTile'), desc: t('owner.mosquesDesc'), href: '/admin/mosques', icon: 'business-outline', tone: 'success' },
    { title: 'Mosque list (Excel)', desc: 'Download every mosque, fill in the details and upload them at once', href: '/admin/mosque-list', icon: 'document-text-outline', tone: 'success' },
    { title: 'Users', desc: 'Who is using the app: active, inactive, deleted, plans', href: '/admin/users', icon: 'pulse-outline', tone: 'accent' },
    { title: 'Leads & enquiries', desc: 'Views, taps and quote requests sent to Halal and Hajj & Umrah businesses', href: '/admin/halal-leads', icon: 'trending-up-outline', tone: 'success' },
    { title: 'Azan usage', desc: 'Minutes broadcast and listened, per mosque and per user, to plan Agora minutes', href: '/admin/azan-usage', icon: 'mic-outline', tone: 'warning' },
    { title: t('owner.admins'), desc: t('owner.adminsDesc'), href: '/admin/managers', icon: 'people-outline', tone: 'accent' },
    { title: t('owner.city'), desc: t('owner.cityDesc'), href: '/admin/city', icon: 'calendar-outline', tone: 'neutral' },
    { title: 'Daily cards', desc: 'Check and approve the five learning cards people see each day', href: '/admin/daily-cards', icon: 'albums-outline', tone: 'success' },
    { title: 'Moon dates', desc: 'Confirm when Ramadan and Eid are, once the moon is sighted', href: '/admin/eid', icon: 'moon-outline', tone: 'warning' },
    { title: t('owner.broadcast'), desc: t('owner.broadcastDesc'), href: '/admin/my-mosques', icon: 'radio-outline', tone: 'accent' },
  ]

  const stat = (label: string, value: number | null, to: Href, kind: Tone) => {
    const c = tone(value ? kind : 'neutral')
    return (
      <Pressable key={to} style={[styles.stat, { backgroundColor: c.bg }]} onPress={() => router.push(to)}>
        <Text style={[styles.statLabel, { color: c.fg }]}>{label}</Text>
        <Text style={[styles.statValue, { color: c.fg }]}>{value === null ? '–' : value}</Text>
      </Pressable>
    )
  }

  const renderTile = (tile: Tile) => {
    const c = tone(tile.tone)
    return (
      <Pressable
        key={tile.href}
        style={({ pressed }) => [styles.tile, pressed && styles.tilePressed]}
        onPress={() => router.push(tile.href)}
        accessibilityRole="button"
        accessibilityLabel={tile.title}
      >
        <View style={[styles.iconWrap, { backgroundColor: c.bg }]}>
          <Ionicons name={tile.icon} size={22} color={c.fg} />
        </View>
        <View style={styles.tileText}>
          <Text style={styles.tileTitle}>{tile.title}</Text>
          <Text style={styles.tileDesc}>{tile.desc}</Text>
        </View>
        {tile.badge ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{tile.badge}</Text>
          </View>
        ) : null}
        <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
      </Pressable>
    )
  }

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.inner}>
        <Text style={styles.greeting}>{t('owner.greeting')}</Text>
        <Text style={styles.lead}>{t('owner.lead')}</Text>

        <View style={styles.statRow}>
          {stat(t('owner.mosquesTile'), mosques ? mosques.length : null, '/admin/mosques', 'success')}
          {stat(t('owner.requests'), pendingRequests, '/admin/mosque-requests', 'warning')}
          {stat(t('correction.ownerTile'), pendingFixes, '/admin/corrections', 'warning')}
        </View>

        {schools.length > 0 ? (
          <View style={styles.chart}>
            <Text style={styles.chartTitle}>{t('owner.bySchool')}</Text>
            {schools.map((row) => (
              <View key={row.label} style={styles.barRow}>
                <Text style={styles.barLabel} numberOfLines={1}>{row.label}</Text>
                <View style={styles.barTrack}>
                  <View style={[styles.barFill, { width: `${Math.max(2, (row.count / schools[0].count) * 100)}%` }]} />
                </View>
                <Text style={styles.barValue}>{row.count}</Text>
              </View>
            ))}
          </View>
        ) : null}

        <Text style={styles.section}>{t('owner.reviewHeading')}</Text>
        <View style={styles.grid}>{review.map(renderTile)}</View>

        <Text style={styles.section}>{t('owner.manageHeading')}</Text>
        <View style={styles.grid}>{manage.map(renderTile)}</View>
      </View>
    </ScrollView>
  )
}

const useStyles = makeAdminStyles(({ colors }) => ({
  page: { flex: 1, backgroundColor: colors.surface0 },
  content: { padding: 16, paddingBottom: 40 },
  inner: { width: '100%', maxWidth: 880, alignSelf: 'center' },
  greeting: { fontSize: 24, fontWeight: '800', color: colors.textPrimary },
  lead: { fontSize: 13, color: colors.textSecondary, marginTop: 4, marginBottom: 16, lineHeight: 19 },
  statRow: { flexDirection: 'row', gap: 12, marginBottom: 8 },
  stat: { flex: 1, borderRadius: radius.md, padding: 14 },
  statLabel: { fontSize: 12, fontWeight: '600' },
  statValue: { fontSize: 28, fontWeight: '800', marginTop: 4 },
  chart: {
    backgroundColor: colors.surface2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginTop: 8,
  },
  chartTitle: { fontSize: 14, fontWeight: '800', color: colors.textPrimary, marginBottom: 10 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  barLabel: { width: 124, fontSize: 12, color: colors.textSecondary, fontWeight: '600' },
  barTrack: { flex: 1, height: 12, borderRadius: 6, backgroundColor: colors.surface1, overflow: 'hidden' },
  barFill: { height: 12, borderRadius: 6, backgroundColor: colors.primary },
  barValue: { width: 40, textAlign: 'right', fontSize: 12, fontWeight: '800', color: colors.textPrimary },
  section: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.textMuted,
    marginTop: 20,
    marginBottom: 10,
  },
  grid: { gap: 10 },
  tile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.surface2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
  },
  tilePressed: { opacity: 0.75 },
  iconWrap: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  tileText: { flex: 1 },
  tileTitle: { fontSize: 16, fontWeight: '800', color: colors.textPrimary },
  tileDesc: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  badge: {
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    paddingHorizontal: 7,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#fff', fontSize: 12, fontWeight: '800' },
}))
