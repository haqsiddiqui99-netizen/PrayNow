import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { Pressable, Text, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { useMosqueNotify } from '@/src/context/MosqueNotifyContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { EID_KIND, jamatMinutes, useEid, useEidDay, useEidMinute } from '@/src/hooks/useEid'
import type { Eid } from '@/src/services/eid'
import type { Mosque } from '@/src/types'
import { eidMessage, shareToWhatsApp } from '@/src/utils/share'

/** "Expected" until the app owner confirms the day, then "Confirmed". */
export function MoonTag({ confirmed }: { confirmed: boolean }) {
  const styles = useStyles()
  const { t } = useLanguage()
  return <Text style={[styles.tag, confirmed ? styles.tagSure : styles.tagMaybe]}>{t(confirmed ? 'eid.confirmed' : 'eid.expected')}</Text>
}

export function EidHeading({ eid }: { eid: Eid }) {
  const styles = useStyles()
  const { t } = useLanguage()
  const eidDay = useEidDay()
  return (
    <View>
      <View style={styles.head}>
        <Text style={styles.title}>{t(EID_KIND[eid.kind])}</Text>
        <MoonTag confirmed={eid.confirmed} />
      </View>
      <Text style={styles.sub}>{eid.confirmed ? eidDay(eid.date) : t('eid.moon', { day: eidDay(eid.date) })}</Text>
    </View>
  )
}

/** Eid namaz on a mosque's own page. Nothing outside the days around Eid. */
export function MosqueEidCard({ mosque }: { mosque: Mosque }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const lang = useLanguage()
  const { t, formatClock } = lang
  const { eid, times } = useEid()
  const eidDay = useEidDay()
  const minute = useEidMinute(eid)
  if (!eid) return null
  const mine = times.find((row) => row.mosqueId === String(mosque.id))
  return (
    <View style={styles.card}>
      <EidHeading eid={eid} />
      {mine ? (
        <>
          <View style={styles.rows}>
            {mine.jamats.map((time, i) => (
              <View key={time} style={[styles.row, jamatMinutes(time) < minute && styles.passed]}>
                <Text style={styles.rowText}>{mine.jamats.length === 1 ? t('eid.jamat') : t('eid.jamatNo', { n: i + 1 })}</Text>
                <Text style={styles.time}>{formatClock(time)}</Text>
              </View>
            ))}
          </View>
          {mine.place ? <Text style={styles.info}>{t('eid.at', { place: mine.place })}</Text> : null}
          {mine.note ? <Text style={styles.info}>{mine.note}</Text> : null}
          <Pressable
            onPress={() =>
              void shareToWhatsApp(
                eidMessage(lang, mosque, mine, t(EID_KIND[eid.kind]), eid.confirmed ? eidDay(eid.date) : t('eid.moon', { day: eidDay(eid.date) })),
              )
            }
            accessibilityRole="button"
            style={({ pressed }) => [styles.soft, pressed && styles.pressed]}>
            <Ionicons name="logo-whatsapp" size={16} color={paper.ink} />
            <Text style={styles.softText}>{t('inbox.share')}</Text>
          </Pressable>
        </>
      ) : (
        <Text style={styles.info}>{t('eid.none')}</Text>
      )}
    </View>
  )
}

/** Eid on Home: the followed mosque's times and the way to every jamat in the city. */
export function EidHomeCard({ mosques }: { mosques: Mosque[] }) {
  const styles = useStyles()
  const router = useRouter()
  const { t, formatClock, mosqueName } = useLanguage()
  const { isSubscribed } = useMosqueNotify()
  const { eid, times } = useEid()
  if (!eid) return null
  const added = mosques.flatMap((mosque) => {
    const row = times.find((x) => x.mosqueId === String(mosque.id))
    return row ? [{ mosque, row }] : []
  })
  const followed = added.filter(({ mosque }) => isSubscribed(mosque.id)).sort((a, b) => a.mosque.distance - b.mosque.distance)
  return (
    <View style={[styles.card, styles.homeCard]}>
      <EidHeading eid={eid} />
      {followed.length ? (
        <View style={styles.rows}>
          {followed.slice(0, 2).map(({ mosque, row }) => (
            <Pressable key={mosque.id} onPress={() => router.push(`/mosque/${mosque.id}`)} accessibilityRole="button" style={styles.row}>
              <Text style={styles.rowText} numberOfLines={1}>
                {mosqueName(mosque)}
              </Text>
              <Text style={styles.time}>{row.jamats.map(formatClock).join(' · ')}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {added.length ? (
        <Pressable onPress={() => router.push('/eid')} accessibilityRole="button" style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
          <Text style={styles.mainText}>{t('eid.find')}</Text>
        </Pressable>
      ) : (
        <Text style={styles.info}>{t('eid.noneNear')}</Text>
      )}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    card: { backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 20, padding: 16 },
    homeCard: { marginHorizontal: 14, marginTop: 12, marginBottom: 4 },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 21, color: paper.ink, flexShrink: 1 },
    tag: { ...bold, fontSize: 12, paddingHorizontal: 11, paddingVertical: 4, borderRadius: 999, overflow: 'hidden' },
    tagSure: { backgroundColor: dark ? '#17382F' : '#E3EFEA', color: dark ? '#9FE0C8' : '#1B5E52' },
    tagMaybe: { backgroundColor: dark ? '#3A2E12' : '#FBF0D9', color: dark ? '#F2C36B' : '#75500F' },
    sub: { ...med, fontSize: 13.5, lineHeight: 19, color: paper.muted, marginTop: 2 },
    rows: { marginTop: 8 },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 42, borderTopWidth: 1, borderTopColor: paper.line },
    passed: { opacity: 0.45 },
    rowText: { ...med, fontSize: 14.5, color: paper.ink, flexShrink: 1 },
    time: { ...bold, fontSize: 15, color: paper.ink },
    info: { ...med, fontSize: 13.5, lineHeight: 19, color: paper.muted, marginTop: 8 },
    soft: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, minHeight: 44, borderRadius: 999, backgroundColor: paper.chip, marginTop: 12 },
    softText: { ...bold, fontSize: 14, color: paper.ink },
    main: { alignItems: 'center', justifyContent: 'center', minHeight: 46, borderRadius: 999, backgroundColor: paper.ink, marginTop: 12 },
    mainText: { ...bold, fontSize: 14.5, color: paper.onInk },
    pressed: { opacity: 0.8 },
  }
})
