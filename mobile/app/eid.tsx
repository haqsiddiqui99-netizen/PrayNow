import { useRouter } from 'expo-router'
import { useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { EidHeading } from '@/src/components/EidParts'
import { PageHeader } from '@/src/components/PageHeader'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { jamatMinutes, refreshEid, useEid, useEidMinute } from '@/src/hooks/useEid'
import { useLocation } from '@/src/hooks/useLocation'
import { useMosques } from '@/src/hooks/useMosques'

/** Every Eid jamat in the city, by time or by distance. */
export default function EidScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { t, mosqueName, placeName, formatClock, formatDistance } = useLanguage()
  const { location } = useLocation()
  const { mosques, loading, reload } = useMosques(location)
  const { data, eid, times } = useEid()
  const minute = useEidMinute(eid)
  const [sort, setSort] = useState<'time' | 'near'>('time')
  const [refreshing, setRefreshing] = useState(false)

  const rows = useMemo(() => {
    const list = mosques.flatMap((mosque) => {
      const row = times.find((x) => x.mosqueId === String(mosque.id))
      if (!row) return []
      // On Eid morning, the next jamat a person can still reach. Null when all of them have passed.
      const next = row.jamats.map(jamatMinutes).find((at) => at >= minute) ?? null
      return [{ mosque, row, next }]
    })
    const late = (next: number | null) => (next === null ? 1 : 0)
    return list.sort(
      (a, b) =>
        late(a.next) - late(b.next) ||
        (sort === 'time' ? (a.next ?? 0) - (b.next ?? 0) : 0) ||
        a.mosque.distance - b.mosque.distance,
    )
  }, [mosques, times, minute, sort])

  const refresh = async () => {
    setRefreshing(true)
    try {
      await Promise.all([refreshEid(true), reload()])
    } finally {
      setRefreshing(false)
    }
  }

  const waiting = !data || (loading && mosques.length === 0)
  return (
    <View style={styles.page}>
      <PageHeader title={t('eid.title')} topInset={insets.top} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={paper.ink} />}>
        {eid ? <EidHeading eid={eid} /> : null}
        {waiting ? (
          <ActivityIndicator color={paper.ink} style={styles.loader} />
        ) : !eid ? (
          <Text style={styles.empty}>{t('eid.notNow')}</Text>
        ) : rows.length === 0 ? (
          <Text style={styles.empty}>{t('eid.noneNear')}</Text>
        ) : (
          <>
            <View style={styles.sorts} accessibilityRole="radiogroup">
              {(['time', 'near'] as const).map((key) => (
                <Pressable
                  key={key}
                  onPress={() => setSort(key)}
                  accessibilityRole="radio"
                  aria-checked={sort === key}
                  style={[styles.sort, sort === key && styles.sortOn]}>
                  <Text style={[styles.sortText, sort === key && styles.sortTextOn]}>{t(key === 'time' ? 'eid.earliest' : 'sort.nearest')}</Text>
                </Pressable>
              ))}
            </View>
            {rows.map(({ mosque, row, next }) => (
              <Pressable
                key={mosque.id}
                onPress={() => router.push(`/mosque/${mosque.id}`)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.card, next === null && styles.over, pressed && styles.pressed]}>
                <Text style={styles.name}>{mosqueName(mosque)}</Text>
                <Text style={styles.meta}>
                  {row.place ? t('eid.at', { place: row.place }) : [placeName(mosque.area), formatDistance(mosque.distance)].filter(Boolean).join(' · ')}
                </Text>
                <View style={styles.times}>
                  {row.jamats.map((time) => (
                    <Text key={time} style={[styles.time, jamatMinutes(time) < minute && styles.gone]}>
                      {formatClock(time)}
                    </Text>
                  ))}
                </View>
                {next === null ? <Text style={styles.meta}>{t('eid.over')}</Text> : null}
              </Pressable>
            ))}
          </>
        )}
      </ScrollView>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    page: { flex: 1, backgroundColor: paper.page },
    content: { padding: 16, width: '100%', maxWidth: 720, alignSelf: 'center' },
    loader: { marginTop: 40 },
    empty: { ...med, fontSize: 14.5, lineHeight: 21, color: paper.muted, textAlign: 'center', marginTop: 32 },
    sorts: { flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 12 },
    sort: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, borderColor: paper.line, backgroundColor: paper.card },
    sortOn: { backgroundColor: paper.ink, borderColor: paper.ink },
    sortText: { ...bold, fontSize: 13.5, color: paper.ink },
    sortTextOn: { color: paper.onInk },
    card: { backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 20, padding: 14, marginBottom: 10 },
    over: { opacity: 0.55 },
    pressed: { opacity: 0.8 },
    name: { ...bold, fontSize: 15.5, color: paper.ink },
    meta: { ...med, fontSize: 13, lineHeight: 18, color: paper.muted, marginTop: 2 },
    times: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 10 },
    time: { ...bold, fontSize: 14, color: paper.ink, backgroundColor: paper.chip, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, overflow: 'hidden' },
    gone: { opacity: 0.45, textDecorationLine: 'line-through' },
  }
})
