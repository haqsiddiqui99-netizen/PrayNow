import { Text, View } from 'react-native'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles } from '@/src/context/ThemeContext'
import type { MosqueNeed } from '@/src/services/api'
import { rupees } from '@/src/utils/donation'

/** "₹12,500 of ₹50,000" with a bar. Counts only what the mosque confirmed; nothing to show gives nothing. */
export function NeedProgress({ need }: { need: MosqueNeed }) {
  const styles = useStyles()
  const { t, digits } = useLanguage()
  const received = need.receivedAmount ?? 0
  const target = need.targetAmount ?? 0
  if (need.kind !== 'fundraising' || (!received && !target)) return null

  return (
    <View style={styles.wrap}>
      <Text style={styles.text}>
        {target
          ? t('donate.progress', { received: digits(rupees(received)), target: digits(rupees(target)) })
          : t('donate.soFar', { received: digits(rupees(received)) })}
      </Text>
      {target ? (
        <View style={styles.track} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={[styles.fill, { width: `${Math.min(100, Math.max(received ? 2 : 0, (received / target) * 100))}%` }]} />
        </View>
      ) : null}
      {received ? <Text style={styles.note}>{t('donate.byMosque')}</Text> : null}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  return {
    wrap: { gap: 5, marginTop: 4 },
    text: { fontFamily: 'Figtree_700Bold', fontSize: 12.5, color: dark ? '#EEF1FA' : '#0F1F2E' },
    track: { height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: dark ? '#4A4028' : '#E9DBB9' },
    fill: { height: 6, borderRadius: 3, backgroundColor: dark ? '#F2C36B' : '#7A4B00' },
    note: { fontFamily: 'Figtree_500Medium', fontSize: 11, color: dark ? '#BDC7E3' : '#5A6676' },
  }
})
