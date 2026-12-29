import { Ionicons } from '@expo/vector-icons'
import { Pressable, Text, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles } from '@/src/context/ThemeContext'
import type { OnAir } from '@/src/services/api'
import type { BroadcastPrayer } from '@/src/types'

const PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha', 'Taraweeh']

/** Shown in place of the azan button while another admin is live. Only the app owner gets a stop button. */
export function OnAirNotice({ onAir, onStop }: { onAir: OnAir; onStop?: () => void }) {
  const styles = useStyles()
  const { t, prayerName } = useLanguage()
  const name = onAir.name || t('onAir.someone')
  const prayer = onAir.prayerName && PRAYERS.includes(onAir.prayerName) ? prayerName(onAir.prayerName as BroadcastPrayer) : ''
  return (
    <View style={styles.box} accessibilityLiveRegion="polite">
      <Ionicons name="radio" size={20} color="#D2402E" />
      <View style={styles.grow}>
        <Text style={styles.title}>
          {onAir.kind === 'announcement'
            ? t('onAir.announcement', { name })
            : prayer
              ? t('onAir.azanFor', { name, prayer })
              : t('onAir.azan', { name })}
        </Text>
        <Text style={styles.sub}>{t('onAir.wait')}</Text>
      </View>
      {onStop ? (
        <Pressable onPress={onStop} hitSlop={8} accessibilityRole="button" style={styles.stop}>
          <Text style={styles.stopText}>{t('onAir.stop')}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    box: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14, padding: 14, borderRadius: 16, backgroundColor: mode === 'dark' ? '#3A2422' : '#FDECEA' },
    grow: { flex: 1, minWidth: 0 },
    title: { fontFamily: 'Figtree_700Bold', fontSize: 14, lineHeight: 19, color: paper.ink },
    sub: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 17, color: paper.muted, marginTop: 1 },
    stop: { borderRadius: 999, backgroundColor: '#B3261E', paddingHorizontal: 14, paddingVertical: 9 },
    stopText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: '#FFFFFF' },
  }
})
