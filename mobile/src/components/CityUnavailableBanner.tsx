import { Text, View } from 'react-native'
import { getSupportedCities } from '@/src/constants/cities'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles } from '@/src/context/ThemeContext'

export function CityUnavailableBanner({ detectedCity }: { detectedCity: string }) {
  const styles = useStyles()
  const { t, placeName } = useLanguage()
  return (
    <View style={styles.banner}>
      <Text style={styles.title}>
        {detectedCity ? t('loc.soonTitle', { place: placeName(detectedCity) }) : t('loc.soonTitleHere')}
      </Text>
      <Text style={styles.body}>{t('loc.soonBody')}</Text>
      <Text style={[styles.body, styles.strong]}>{getSupportedCities().map((c) => placeName(c.name)).join(', ')}</Text>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    banner: {
      backgroundColor: paper.card,
      borderWidth: 1,
      borderColor: paper.line,
      borderRadius: 20,
      padding: 14,
      marginBottom: 12,
    },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 20, color: paper.ink, marginBottom: 6 },
    body: { fontFamily: 'Figtree_500Medium', fontSize: 13, color: paper.muted, lineHeight: 18, marginTop: 4 },
    strong: { fontFamily: 'Figtree_700Bold', color: paper.ink },
  }
})
