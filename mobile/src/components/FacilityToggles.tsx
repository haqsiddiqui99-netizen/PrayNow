import { Pressable, Text, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { renderFacilityIcon } from '@/src/utils/facilities'

export const FACILITY_OPTIONS = [
  'Wudu Area',
  'Washroom',
  'Two-wheeler parking',
  'Four-wheeler parking',
  'WiFi',
  'Wheelchair access',
  'Chairs available',
  'Drinking water',
  'Women section',
  'Library',
  'AC',
] as const

/** One row per facility with an on/off switch, in the app's off-white and black theme. */
export function FacilityToggles({ value, onChange }: { value: string[]; onChange: (next: string[]) => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { facilityName } = useLanguage()
  const ink = paperColors(mode).ink

  return (
    <View style={styles.card}>
      {FACILITY_OPTIONS.map((name, index) => {
        const on = value.includes(name)
        return (
          <View key={name} style={[styles.row, index === FACILITY_OPTIONS.length - 1 && styles.rowLast]}>
            <View style={styles.icon}>{renderFacilityIcon(name, 16, ink)}</View>
            <Text style={styles.name}>{facilityName(name)}</Text>
            <Pressable
              onPress={() => onChange(on ? value.filter((v) => v !== name) : [...value, name])}
              hitSlop={8}
              accessibilityRole="switch"
              accessibilityState={{ checked: on }}
              accessibilityLabel={facilityName(name)}
              style={[styles.sw, on && styles.swOn]}>
              <View style={[styles.knob, on && styles.knobOn]} />
            </Pressable>
          </View>
        )
      })}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const dark = mode === 'dark'
  return {
    card: { backgroundColor: paper.card, borderRadius: 20, borderWidth: 1, borderColor: paper.line, paddingHorizontal: 12 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: paper.line },
    rowLast: { borderBottomWidth: 0 },
    icon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    name: { flex: 1, fontFamily: 'Figtree_600SemiBold', fontSize: 14, color: paper.ink },
    sw: { width: 36, height: 22, borderRadius: 11, backgroundColor: dark ? '#27304E' : '#D5DCE6', padding: 2 },
    swOn: { backgroundColor: paper.ink },
    knob: { width: 18, height: 18, borderRadius: 9, backgroundColor: '#FFFFFF' },
    knobOn: { marginLeft: 14, backgroundColor: paper.onInk },
  }
})
