import { ActivityIndicator, FlatList, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { JamaatRow, PrayerEnds, ReachModes } from '@/src/components/JamaatParts'
import { PageHeader } from '@/src/components/PageHeader'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { useJamaats } from '@/src/hooks/useJamaats'
import { useLocation } from '@/src/hooks/useLocation'
import { useMosques } from '@/src/hooks/useMosques'

/** Every mosque nearby for this prayer: those still in reach first, by time, then the missed ones. */
export default function JamaatsScreen() {
  const styles = useStyles()
  const { mode: theme } = useTheme()
  const paper = paperColors(theme)
  const insets = useSafeAreaInsets()
  const { t, prayerName } = useLanguage()
  const { location } = useLocation()
  const { mosques, loading } = useMosques(location)
  const { jamaats, located, mode, setMode, isSet, toggle } = useJamaats(mosques, true)
  const prayer = jamaats ? prayerName(jamaats.juma ? 'Juma' : jamaats.prayer) : ''
  const noneLeft = jamaats !== null && jamaats.list.every((row) => row.state === 'missed')
  return (
    <View style={styles.page}>
      <PageHeader title={jamaats ? t('reach.near', { prayer }) : t('reach.page')} topInset={insets.top} />
      <FlatList
        data={jamaats?.list ?? []}
        keyExtractor={(row) => row.mosque.id}
        contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]}
        ListHeaderComponent={
          <View style={styles.top}>
            <ReachModes value={mode} onChange={setMode} />
            {noneLeft ? (
              <View>
                <Text style={styles.none}>{t('reach.none', { prayer })}</Text>
                <PrayerEnds jamaats={jamaats} />
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          located && loading ? (
            <ActivityIndicator color={paper.ink} style={styles.empty} />
          ) : (
            <Text style={[styles.note, styles.empty]}>{t(located ? 'reach.empty' : 'reach.needLocation')}</Text>
          )
        }
        ListFooterComponent={jamaats ? <Text style={[styles.note, styles.foot]}>{t('reach.estimate')}</Text> : null}
        renderItem={({ item }) => <JamaatRow row={item} mode={mode} reminded={isSet(item)} onRemind={() => void toggle(item)} />}
      />
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  return {
    page: { flex: 1, backgroundColor: paper.page },
    content: { paddingHorizontal: 14, paddingTop: 6, width: '100%', maxWidth: 720, alignSelf: 'center' },
    top: { gap: 14, marginBottom: 4 },
    none: { fontFamily: 'Figtree_700Bold', fontSize: 15, lineHeight: 21, color: paper.ink },
    note: { ...med, fontSize: 13, lineHeight: 19, color: paper.muted, textAlign: 'center' },
    empty: { marginTop: 40 },
    foot: { marginTop: 16 },
  }
})
