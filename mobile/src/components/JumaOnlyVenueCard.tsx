import { Ionicons } from '@expo/vector-icons'
import { Text, View } from 'react-native'
import { GoogleMapsButton } from '@/src/components/GoogleMapsButton'
import { MosqueNotifyToggle } from '@/src/components/MosqueNotifyToggle'
import { ScriptText } from '@/src/components/ScriptText'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import type { Mosque, TravelMode } from '@/src/types'
import { getJumaSessions } from '@/src/utils/jumaTimings'

/** Home card for a place that holds only Friday prayer, or only Taraweeh: no daily prayer row. */
export function JumaOnlyVenueCard({ mosque, travelMode }: { mosque: Mosque; travelMode: TravelMode }) {
  const styles = useStyles()
  const { colors } = useTheme()
  const { t, mosqueName, mosqueAddress, formatDistance } = useLanguage()
  const taraweehOnly = mosque.venueType === 'taraweeh_only'
  const taraweeh = mosque.taraweeh
  const sessions = getJumaSessions(mosque.jumaTimings).filter((s) => s.khutba || s.namaz || s.azan)

  return (
    <View>
      <View style={styles.head}>
        <View style={styles.title}>
          <ScriptText style={styles.name} numberOfLines={2}>{mosqueName(mosque)}</ScriptText>
          <View style={styles.tag}>
            <Text style={styles.tagText}>{taraweehOnly ? t('venue.taraweehOnlyTag') : t('venue.jumaOnlyTag')}</Text>
          </View>
          <ScriptText style={styles.address} numberOfLines={2}>
            {[mosqueAddress(mosque), formatDistance(mosque.distance)].filter(Boolean).join(' · ')}
          </ScriptText>
        </View>
        <MosqueNotifyToggle mosqueId={mosque.id} />
        <GoogleMapsButton mosque={mosque} travelMode={travelMode} />
      </View>

      {taraweehOnly ? (
        <View style={styles.strip}>
          <View style={styles.stripHead}>
            <Ionicons name="moon-outline" size={14} color={colors.warningText} />
            <Text style={styles.stripTitle}>{t('venue.taraweehTitle')}</Text>
          </View>
          <View style={styles.sessionRow}>
            <Text style={styles.time}>{t('venue.startTime')} <Text style={styles.bold}>{taraweeh?.startTime || '—'}</Text></Text>
            {taraweeh ? <Text style={styles.time}>{t('venue.rakahs')} <Text style={styles.bold}>{taraweeh.rakahs}</Text></Text> : null}
            {taraweeh ? <Text style={styles.time}>{t('venue.nights')} <Text style={styles.bold}>{taraweeh.nights}</Text></Text> : null}
          </View>
        </View>
      ) : (
      <View style={styles.strip}>
        <View style={styles.stripHead}>
          <Ionicons name="calendar-outline" size={14} color={colors.warningText} />
          <Text style={styles.stripTitle}>{t('venue.fridayOnly')}</Text>
        </View>
        {sessions.map((s, i) => (
          <View key={i} style={styles.sessionRow}>
            {sessions.length > 1 ? <Text style={styles.sessionLabel}>{t('owner.jumaSitting', { n: i + 1 })}</Text> : null}
            {s.azan ? <Text style={styles.time}>{t('admin.azan')} <Text style={styles.bold}>{s.azan}</Text></Text> : null}
            {s.khutba ? <Text style={styles.time}>{t('owner.jumaKhutba')} <Text style={styles.bold}>{s.khutba}</Text></Text> : null}
            {s.namaz ? <Text style={styles.time}>{t('admin.namaz')} <Text style={styles.bold}>{s.namaz}</Text></Text> : null}
          </View>
        ))}
      </View>
      )}
      <Text style={styles.note}>{taraweehOnly ? t('venue.ramadanOnly') : t('venue.noDaily')}</Text>
    </View>
  )
}

const useStyles = makeStyles(({ colors }) => ({
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  title: { flex: 1 },
  name: { fontSize: 16, fontWeight: '800', color: colors.textPrimary },
  tag: {
    alignSelf: 'flex-start',
    backgroundColor: colors.warningBg,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginTop: 4,
  },
  tagText: { fontSize: 11, fontWeight: '800', color: colors.warningText },
  address: { fontSize: 12, color: colors.textMuted, marginTop: 4 },
  strip: {
    backgroundColor: colors.warningBg,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    borderRadius: 12,
    padding: 12,
    marginTop: 12,
    gap: 6,
  },
  stripHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stripTitle: { fontSize: 12, fontWeight: '800', color: colors.warningText },
  sessionRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 14, rowGap: 2 },
  sessionLabel: { fontSize: 12, fontWeight: '800', color: colors.warningText },
  time: { fontSize: 13, color: colors.warningText },
  bold: { fontWeight: '800' },
  note: { fontSize: 11, color: colors.textMuted, marginTop: 8 },
}))
