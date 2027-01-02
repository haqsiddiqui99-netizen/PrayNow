import { useLocalSearchParams } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { MosqueCard } from '@/src/components/MosqueCard'
import { MosqueEidCard } from '@/src/components/EidParts'
import { MosqueNikahCard } from '@/src/components/MosqueNikahCard'
import { MosqueClassesCard } from '@/src/components/ClassParts'
import { AskImamCard } from '@/src/components/AskImamCard'
import { MosqueRamadanCard } from '@/src/components/RamadanBoardParts'
import { TimeQuestion } from '@/src/components/TimesCheck'
import { NoAdminCard } from '@/src/components/NoAdminCard'
import { MosqueNeedsSection } from '@/src/components/MosqueNeeds'
import { MosquePinSheet } from '@/src/components/MosquePinSheet'
import { BoardTimesSheet } from '@/src/components/BoardTimesSheet'
import { MosqueCorrectionSheet } from '@/src/components/MosqueCorrectionSheet'
import { getOtherMosqueEvents } from '@/src/components/MosqueFridaySection'
import { MosqueStaffSection } from '@/src/components/MosqueStaffSection'
import { PageHeader, pageBackground } from '@/src/components/PageHeader'
import { radius } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { useLocation } from '@/src/hooks/useLocation'
import { useRoadDistances } from '@/src/hooks/useRoadDistances'
import { fetchMosques } from '@/src/services/api'
import type { Mosque, PrayerName } from '@/src/types'
import { needsBoardTimes } from '@/src/utils/boardTimes'
import { applyUserDistances } from '@/src/utils/geo'

export default function MosqueDetailScreen() {
  const styles = useStyles()
  const { colors } = useTheme()
  const { id, times } = useLocalSearchParams<{ id: string; times?: string }>()
  const insets = useSafeAreaInsets()
  const { t, mosqueName } = useLanguage()
  const { location } = useLocation()
  const roads = useRoadDistances(location.lat, location.lng)
  const [found, setFound] = useState<Mosque | null>(null)
  const mosque = useMemo(
    () => (found ? applyUserDistances([found], location.lat, location.lng, roads)[0] : null),
    [found, location.lat, location.lng, roads],
  )
  const [loading, setLoading] = useState(true)
  const [correctionOpen, setCorrectionOpen] = useState(false)
  const [pinOpen, setPinOpen] = useState(false)
  // Opened straight from the "You are at" message.
  const [timesOpen, setTimesOpen] = useState(times === '1')
  const [wrongPrayer, setWrongPrayer] = useState<PrayerName>()
  const otherEvents = mosque ? getOtherMosqueEvents(mosque.events) : []

  useEffect(() => {
    void (async () => {
      const list = await fetchMosques()
      setFound(list.find((m) => m.id === id) ?? null)
      setLoading(false)
    })()
  }, [id])

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    )
  }

  if (!mosque) {
    return (
      <View style={styles.center}>
        <Text style={styles.notFound}>{t('detail.notFound')}</Text>
      </View>
    )
  }

  return (
    <View style={styles.page}>
      <PageHeader title={t('detail.title')} topInset={insets.top} />

      <ScrollView style={styles.scroll} contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]}>
        <MosqueCard
          mosque={mosque}
          travelMode="driving"
          homeCompact
          static
          showContact
          hideStaff
        />

        <TimeQuestion
          key={`ask-${mosque.id}`}
          mosque={mosque}
          onWrong={(prayer) => {
            setWrongPrayer(prayer)
            setCorrectionOpen(true)
          }}
        />
        <MosqueEidCard mosque={mosque} />
        <MosqueRamadanCard key={mosque.id} mosqueId={mosque.id} />

        <MosqueClassesCard key={`classes-${mosque.id}`} mosque={mosque} />
        <AskImamCard key={`imam-${mosque.id}`} mosqueId={String(mosque.id)} />
        <MosqueNikahCard key={`nikah-${mosque.id}`} mosque={mosque} />

        <MosqueStaffSection mosque={mosque} />
        <NoAdminCard key={`manage-${mosque.id}`} mosque={mosque} />

        {/* The card above has the prayer times; Taraweeh is the one thing it doesn't show. */}
        {mosque.taraweeh?.enabled || mosque.venueType === 'taraweeh_only' ? (
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>Taraweeh</Text>
            <Text style={styles.eventItem}>
              Night {mosque.taraweeh?.night} of {mosque.taraweeh?.nights} · starts {mosque.taraweeh?.startTime} ·{' '}
              {mosque.taraweeh?.rakahs} rak‘ahs
            </Text>
          </View>
        ) : null}

        {otherEvents.length > 0 ? (
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>{t('detail.events')}</Text>
            {otherEvents.map((event) => (
              <View key={event} style={styles.eventRow}>
                <Ionicons name="calendar-outline" size={14} color={colors.textMuted} />
                <Text style={styles.eventItem}>{event}</Text>
              </View>
            ))}
          </View>
        ) : null}

        <MosqueNeedsSection mosqueId={mosque.id} mosqueName={mosqueName(mosque)} />

        {needsBoardTimes(mosque) ? (
          <Pressable
            onPress={() => setTimesOpen(true)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.card, styles.actionRow, pressed && { opacity: 0.85 }]}>
            <Ionicons name="time-outline" size={18} color={colors.textPrimary} />
            <View style={styles.actionText}>
              <Text style={styles.actionTitle}>{t('seen.entry')}</Text>
              <Text style={styles.sectionHint}>{t('seen.entryHint')}</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
          </Pressable>
        ) : null}

        <Pressable
          onPress={() => {
            setWrongPrayer(undefined)
            setCorrectionOpen(true)
          }}
          accessibilityRole="button"
          style={({ pressed }) => [styles.card, styles.actionRow, pressed && { opacity: 0.85 }]}>
          <Ionicons name="create-outline" size={18} color={colors.textPrimary} />
          <View style={styles.actionText}>
            <Text style={styles.actionTitle}>{t('correction.title')}</Text>
            <Text style={styles.sectionHint}>{t('correction.entryHint')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
        </Pressable>

        <Pressable
          onPress={() => setPinOpen(true)}
          accessibilityRole="button"
          style={({ pressed }) => [styles.card, styles.actionRow, pressed && { opacity: 0.85 }]}>
          <Ionicons name="location-outline" size={18} color={colors.textPrimary} />
          <View style={styles.actionText}>
            <Text style={styles.actionTitle}>{t('pin.title')}</Text>
            <Text style={styles.sectionHint}>{t('pin.hint')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
        </Pressable>
      </ScrollView>

      <BoardTimesSheet mosque={mosque} visible={timesOpen} onClose={() => setTimesOpen(false)} />

      <MosquePinSheet mosque={mosque} visible={pinOpen} onClose={() => setPinOpen(false)} />

      <MosqueCorrectionSheet mosque={mosque} prayer={wrongPrayer} visible={correctionOpen} onClose={() => setCorrectionOpen(false)} />
    </View>
  )
}

const useStyles = makeStyles(({ colors, shadows, mode }) => ({
  page: { flex: 1, backgroundColor: pageBackground(mode) },
  scroll: { flex: 1 },
  content: { padding: 16, paddingBottom: 32, gap: 14 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: pageBackground(mode) },
  notFound: { color: colors.textSecondary, fontWeight: '600' },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  actionText: { flex: 1, minWidth: 0, gap: 2 },
  actionTitle: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  section: {
    gap: 6,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  sectionHint: {
    fontSize: 12,
    color: colors.textMuted,
    fontWeight: '500',
    marginBottom: 2,
  },
  card: {
    backgroundColor: colors.surface2,
    borderRadius: radius.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.soft,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.pageAccent,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  eventRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  eventItem: { flex: 1, fontSize: 13, color: colors.textSecondary, fontWeight: '500' },
}))
