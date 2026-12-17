import { Text, View } from 'react-native'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { madhabIdOf, mosqueSchoolLabel, type MosqueMadhabId } from '@/src/utils/mosqueSort'

type Tone = { bg: string; ink: string }

/** One colour per school or group, so it can be recognised while scrolling. */
const TONES: Record<MosqueMadhabId | 'sunni', { light: Tone; dark: Tone }> = {
  sunni: { light: { bg: '#EDF0F4', ink: '#46525F' }, dark: { bg: '#27304E', ink: '#CBD4EC' } },
  hanafi: { light: { bg: '#DDF1F3', ink: '#135560' }, dark: { bg: '#14363F', ink: '#8FD8E3' } },
  barelvi: { light: { bg: '#E0F1E9', ink: '#17573F' }, dark: { bg: '#17382E', ink: '#86D9B7' } },
  deobandi: { light: { bg: '#E2ECFA', ink: '#1D4680' }, dark: { bg: '#1D3359', ink: '#A6C8F8' } },
  'ahle-hadees': { light: { bg: '#FBEDD3', ink: '#70470A' }, dark: { bg: '#40310F', ink: '#F2C97A' } },
  shafii: { light: { bg: '#FBE7EC', ink: '#86294A' }, dark: { bg: '#43202F', ink: '#F3AFC4' } },
  maliki: { light: { bg: '#EFF1D8', ink: '#535A12' }, dark: { bg: '#33371A', ink: '#D3DA8E' } },
  hanbali: { light: { bg: '#F3E8DF', ink: '#6B4327' }, dark: { bg: '#3D2C21', ink: '#E5BFA2' } },
  jafri: { light: { bg: '#ECE7F8', ink: '#4B3A86' }, dark: { bg: '#302A55', ink: '#C9BDF6' } },
}

/** Coloured label such as "Sunni · Barelvi". Shows nothing when the school is not known. */
export function SchoolLabel({ sect }: { sect: string | null | undefined }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t } = useLanguage()
  const label = mosqueSchoolLabel(sect, t)
  if (!label) return null
  const tone = TONES[madhabIdOf(sect || '') ?? 'sunni'][mode === 'dark' ? 'dark' : 'light']
  return (
    <View style={[styles.pill, { backgroundColor: tone.bg }]}>
      <Text style={[styles.text, { color: tone.ink }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  )
}

const useStyles = makeStyles(() => ({
  pill: { maxWidth: '100%', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999 },
  text: { fontFamily: 'Figtree_700Bold', fontSize: 12.5 },
}))
