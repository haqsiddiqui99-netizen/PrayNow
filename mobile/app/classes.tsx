import { useRouter } from 'expo-router'
import { useMemo, useState } from 'react'
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ClassItem } from '@/src/components/ClassParts'
import { LoadFailed } from '@/src/components/LoadFailed'
import { PageHeader } from '@/src/components/PageHeader'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { refreshClasses, useClasses } from '@/src/hooks/useClasses'
import { useLocation } from '@/src/hooks/useLocation'
import { useMosques } from '@/src/hooks/useMosques'
import type { ClassAudience } from '@/src/services/classes'

const FILTERS = ['all', 'children', 'women', 'men'] as const
type Filter = (typeof FILTERS)[number]
const FITS: Record<Exclude<Filter, 'all'>, ClassAudience[]> = {
  children: ['children', 'boys', 'girls', 'everyone'],
  women: ['women', 'everyone'],
  men: ['men', 'everyone'],
}

/** Quran and maktab classes at mosques nearby, the nearest first. */
export default function ClassesScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { t, mosqueName, placeName, formatDistance } = useLanguage()
  const { location } = useLocation()
  const { mosques, loading } = useMosques(location)
  const { classes, failed, mine, setMine, signedIn } = useClasses()
  const [filter, setFilter] = useState<Filter>('all')

  const rows = useMemo(() => {
    const near = new Map(mosques.map((mosque) => [String(mosque.id), mosque]))
    return (classes ?? [])
      .filter((item) => filter === 'all' || FITS[filter].includes(item.audience))
      .flatMap((item) => {
        const mosque = near.get(item.mosqueId)
        return mosque ? [{ item, mosque }] : []
      })
      .sort((a, b) => a.mosque.distance - b.mosque.distance)
  }, [classes, mosques, filter])

  return (
    <View style={styles.page}>
      <PageHeader title={t('class.near')} topInset={insets.top} />
      <FlatList
        data={rows}
        keyExtractor={(row) => row.item.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]}
        ListHeaderComponent={
          <View style={styles.chips} accessibilityRole="radiogroup">
            {FILTERS.map((key) => (
              <Pressable
                key={key}
                onPress={() => setFilter(key)}
                accessibilityRole="radio"
                aria-checked={filter === key}
                style={[styles.chip, filter === key && styles.chipOn]}>
                <Text style={[styles.chipText, filter === key && styles.chipTextOn]}>{t(key === 'all' ? 'class.all' : `class.for.${key}`)}</Text>
              </Pressable>
            ))}
          </View>
        }
        ListEmptyComponent={
          classes === null && failed ? (
            <LoadFailed message={t('class.loadFailed')} onRetry={() => void refreshClasses()} />
          ) : classes === null || loading ? (
            <ActivityIndicator color={paper.ink} style={styles.empty} />
          ) : (
            <Text style={[styles.note, styles.empty]}>{t('class.none')}</Text>
          )
        }
        renderItem={({ item: { item, mosque } }) => (
          <View style={styles.card}>
            <Pressable onPress={() => router.push(`/mosque/${mosque.id}`)} accessibilityRole="link" style={styles.mosque}>
              <View style={styles.grow}>
                <Text style={styles.name} numberOfLines={2}>
                  {mosqueName(mosque)}
                </Text>
                {mosque.area ? <Text style={styles.area}>{placeName(mosque.area)}</Text> : null}
              </View>
              <Text style={styles.away}>{formatDistance(mosque.distance)}</Text>
            </Pressable>
            <ClassItem item={item} mine={mine} onMine={setMine} signedIn={signedIn} />
          </View>
        )}
      />
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    page: { flex: 1, backgroundColor: paper.page },
    content: { paddingHorizontal: 14, paddingTop: 6, width: '100%', maxWidth: 720, alignSelf: 'center', gap: 12 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 15, borderRadius: 999, borderWidth: 1, borderColor: paper.line, backgroundColor: paper.card },
    chipOn: { backgroundColor: paper.ink, borderColor: paper.ink },
    chipText: { ...bold, fontSize: 13.5, color: paper.ink },
    chipTextOn: { color: paper.onInk },
    card: { backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 20, padding: 16 },
    mosque: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 12, marginBottom: 12, borderBottomWidth: 1, borderBottomColor: paper.line },
    grow: { flex: 1, minWidth: 0 },
    name: { ...bold, fontSize: 14.5, lineHeight: 20, color: paper.ink },
    area: { ...med, fontSize: 13, lineHeight: 18, color: paper.muted },
    away: { ...bold, fontSize: 13, color: paper.muted },
    note: { ...med, fontSize: 14, lineHeight: 20, color: paper.muted, textAlign: 'center' },
    empty: { marginTop: 40 },
  }
})
