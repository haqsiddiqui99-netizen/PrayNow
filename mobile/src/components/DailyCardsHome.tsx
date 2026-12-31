import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { Pressable, Text, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { useDailyCards } from '@/src/hooks/useDailyCards'

/** On Home: the way into today's five cards. Not there until the app owner has approved cards. */
export function DailyCardsHome() {
  const styles = useStyles()
  const { mode } = useTheme()
  const router = useRouter()
  const { t, digits } = useLanguage()
  const { set, seen } = useDailyCards()
  const total = set?.cards.length ?? 0
  if (!total) return null
  const done = seen >= total
  return (
    <Pressable onPress={() => router.push('/five')} accessibilityRole="button" style={styles.card}>
      <View style={styles.row}>
        <View style={styles.grow}>
          <Text style={styles.title}>{t('five.title')}</Text>
          <Text style={styles.sub}>{done ? t('five.homeDone') : seen > 0 ? digits(t('five.left', { count: total - seen })) : t('five.homeSub')}</Text>
        </View>
        <Ionicons name={done ? 'checkmark-circle' : 'chevron-forward'} size={done ? 22 : 18} color={done ? paperColors(mode).accent : paperColors(mode).muted} />
      </View>
      <View style={styles.bars}>
        {set?.cards.map((card, i) => <View key={card.id} style={[styles.bar, i < seen && styles.barOn]} />)}
      </View>
    </Pressable>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    card: { backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 20, padding: 16, marginHorizontal: 14, marginTop: 12, marginBottom: 4 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    grow: { flex: 1, minWidth: 0 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 21, lineHeight: 26, color: paper.ink },
    sub: { fontFamily: 'Figtree_500Medium', fontSize: 13, lineHeight: 18, color: paper.muted, marginTop: 2 },
    bars: { flexDirection: 'row', gap: 5, marginTop: 12 },
    bar: { flex: 1, height: 5, borderRadius: 3, backgroundColor: paper.chip },
    barOn: { backgroundColor: paper.accent },
  }
})
