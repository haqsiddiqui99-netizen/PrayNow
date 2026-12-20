import { useLocalSearchParams } from 'expo-router'
import { useGoBack } from '@/src/hooks/useGoBack'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { MosqueCard } from '@/src/components/MosqueCard'
import { MosqueNeedsSection } from '@/src/components/MosqueNeeds'
import { MosqueCorrectionSheet } from '@/src/components/MosqueCorrectionSheet'
import { getOtherMosqueEvents, MosqueFridaySection } from '@/src/components/MosqueFridaySection'
import { MosqueStaffSection } from '@/src/components/MosqueStaffSection'
import { MosqueTimingsGrid } from '@/src/components/MosqueTimingsGrid'
import { radius } from '@/src/constants/theme'
import { hasDailyPrayers } from '@/src/utils/venue'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { fetchMosques } from '@/src/services/api'
import type { Mosque } from '@/src/types'
import { getCurrentPrayerForMosques } from '@/src/utils/prayerSchedule'
export default function MosqueDetailScreen() {
  const styles = useStyles()
  const { colors } = useTheme()
  const { id } = useLocalSearchParams<{ id: string }>()
  const goBack = useGoBack()
  const insets = useSafeAreaInsets()
  const { t, mosqueName } = useLanguage()
  const [mosque, setMosque] = useState<Mosque | null>(null)
  const [loading, setLoading] = useState(true)
  const [correctionOpen, setCorrectionOpen] = useState(false)
  const currentPrayer = getCurrentPrayerForMosques()
  const otherEvents = mosque ? getOtherMosqueEvents(mosque.events) : []

  useEffect(() => {
    void (async () => {
      const list = await fetchMosques()
      setMosque(list.find((m) => m.id === id) ?? null)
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
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <Pressable style={styles.backRow} onPress={goBack} hitSlop={8}>
          <Ionicons name="chevron-back" size={22} color="#fff" />
          <Text style={styles.headerTitle} numberOfLines={1}>
            {t('detail.title')}
          </Text>
        </Pressable>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <MosqueCard
          mosque={mosque}
          travelMode="driving"
          homeCompact
          static
          showContact
          hideStaff
        />

        <MosqueStaffSection mosque={mosque} />

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t('detail.allTimes')}</Text>
          <Text style={styles.sectionHint}>{t('detail.allTimesHint')}</Text>
          {mosque.taraweeh?.enabled || mosque.venueType === 'taraweeh_only' ? (
            <View style={styles.card}>
              <Text style={styles.sectionLabel}>Taraweeh</Text>
              <Text style={styles.eventItem}>
                Night {mosque.taraweeh?.night} of {mosque.taraweeh?.nights} · starts {mosque.taraweeh?.startTime} ·{' '}
                {mosque.taraweeh?.rakahs} rak‘ahs
              </Text>
            </View>
          ) : null}
          {hasDailyPrayers(mosque) ? (
            <MosqueTimingsGrid mosque={mosque} currentPrayer={currentPrayer?.name ?? null} compact />
          ) : null}
          {mosque.venueType === 'taraweeh_only' ? null : <MosqueFridaySection mosque={mosque} />}
        </View>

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

        <Pressable
          onPress={() => setCorrectionOpen(true)}
          accessibilityRole="button"
          style={({ pressed }) => [styles.card, styles.actionRow, pressed && { opacity: 0.85 }]}>
          <Ionicons name="create-outline" size={18} color={colors.textPrimary} />
          <View style={styles.actionText}>
            <Text style={styles.actionTitle}>{t('correction.title')}</Text>
            <Text style={styles.sectionHint}>{t('correction.entryHint')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
        </Pressable>
      </ScrollView>

      <MosqueCorrectionSheet mosque={mosque} visible={correctionOpen} onClose={() => setCorrectionOpen(false)} />
    </View>
  )
}

const useStyles = makeStyles(({ colors, shadows }) => ({
  page: { flex: 1, backgroundColor: colors.surface0 },
  scroll: { flex: 1 },
  content: { padding: 16, paddingBottom: 32, gap: 14 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface0 },
  notFound: { color: colors.textSecondary, fontWeight: '600' },
  header: {
    backgroundColor: colors.headerBg,
    paddingHorizontal: 16,
    paddingBottom: 14,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
  },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  actionText: { flex: 1, minWidth: 0, gap: 2 },
  actionTitle: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 40,
  },
  headerTitle: {
    flex: 1,
    fontSize: 20,
    fontWeight: '800',
    color: '#fff',
    letterSpacing: -0.3,
  },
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
