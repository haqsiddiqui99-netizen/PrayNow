import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useMemo, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { MoonTag } from '@/src/components/EidParts'
import { PageHeader } from '@/src/components/PageHeader'
import { IftarNear } from '@/src/components/RamadanBoardParts'
import { MyFasts } from '@/src/components/RamadanParts'
import { paperColors } from '@/src/constants/theme'
import { useCityPrayer } from '@/src/context/CityPrayerContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { DUAS } from '@/src/data/duas'
import { jamatMinutes, useEidDay } from '@/src/hooks/useEid'
import { useLocation } from '@/src/hooks/useLocation'
import { localeOf } from '@/src/hooks/useMosqueEvents'
import { useMosques } from '@/src/hooks/useMosques'
import { useNextFastMoment, useRamadan, useRamadanTable } from '@/src/hooks/useRamadan'
import { askForFastSheet } from '@/src/services/fastSheet'
import { loadReminderKeys } from '@/src/services/prayerReminders'
import type { FastAlert } from '@/src/utils/fastDays'
import { ramadanMessage, shareToWhatsApp } from '@/src/utils/share'

const IFTAR_DUA = DUAS.find((dua) => dua.id === 'iftar')
const TARAWEEH_SHOWN = 5

const clockOf = (min: number) =>
  `${((Math.floor(min / 60) + 11) % 12) + 1}:${String(min % 60).padStart(2, '0')} ${min % 1440 < 720 ? 'AM' : 'PM'}`

/** Sehri and iftar, the fasts, Taraweeh nearby and the whole month's times. */
export default function RamadanScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const lang = useLanguage()
  const { t, language, digits, formatClock, formatDuration, formatDistance, mosqueName, placeName } = lang
  const { config } = useCityPrayer()
  const { location } = useLocation()
  const { mosques } = useMosques(location)
  const { span, day, tonight, today } = useRamadan()
  const table = useRamadanTable()
  const moment = useNextFastMoment(table)
  const eidDay = useEidDay()
  const [duaOpen, setDuaOpen] = useState(false)
  const [wholeMonth, setWholeMonth] = useState(false)
  const [allTaraweeh, setAllTaraweeh] = useState(false)
  const [alerts, setAlerts] = useState<string[]>([])

  useFocusEffect(
    useCallback(() => {
      void loadReminderKeys()
        .then(setAlerts)
        .catch(() => {})
    }, []),
  )

  const time = (min: number) => formatClock(clockOf(min))
  const short = (date: Date) => digits(date.toLocaleDateString(localeOf(language), { weekday: 'short', day: 'numeric', month: 'short' }))
  const shown = moment?.row ?? (day ? table[day - 1] : undefined)

  const taraweeh = useMemo(() => {
    const done = (nights: number) => tonight > nights
    return mosques
      .flatMap((mosque) => (mosque.taraweeh?.enabled ? [{ mosque, prayer: mosque.taraweeh, over: done(mosque.taraweeh.nights) }] : []))
      .sort(
        (a, b) =>
          Number(a.over) - Number(b.over) ||
          jamatMinutes(a.prayer.startTime) - jamatMinutes(b.prayer.startTime) ||
          a.mosque.distance - b.mosque.distance,
      )
  }, [mosques, tonight])

  // The week from today, or the first one before Ramadan.
  const firstRow = Math.min(Math.max(0, day - 1), Math.max(0, table.length - 7))
  const rows = wholeMonth ? table : table.slice(firstRow, firstRow + 7)

  const openAlert = (which: FastAlert) => {
    askForFastSheet(which)
    router.navigate('/(tabs)')
  }

  return (
    <View style={styles.page}>
      <PageHeader title={t('hijri.9')} topInset={insets.top} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]}>
        <View style={styles.hero}>
          <View style={styles.between}>
            <Text style={styles.heroTitle}>{day ? t('ramadan.dayNo', { day }) : t('event.ramadan')}</Text>
            <MoonTag confirmed={span.confirmed} />
          </View>
          <Text style={styles.heroSub}>
            {day ? `${short(today)} · ${placeName(config.city)}` : span.confirmed ? eidDay(span.start) : t('eid.moon', { day: eidDay(span.start) })}
          </Text>
          {moment ? (
            <Text style={styles.count}>
              {t(moment.which === 'iftar' ? 'ramadan.iftarIn' : 'ramadan.sehriIn', { duration: formatDuration(moment.left) })}
            </Text>
          ) : null}
          {shown ? (
            <View style={[styles.between, styles.heroTimes]}>
              <Text style={styles.heroTime}>{`${t('share.sehriEnds')} ${time(shown.sehri)}`}</Text>
              <Text style={styles.heroTime}>{`${t('timings.eftari')} ${time(shown.iftar)}`}</Text>
            </View>
          ) : null}
        </View>

        {IFTAR_DUA ? (
          <View style={styles.card}>
            <Pressable onPress={() => setDuaOpen((open) => !open)} accessibilityRole="button" aria-expanded={duaOpen} style={styles.between}>
              <Text style={styles.rowTitle}>{t('ramadan.iftarDua')}</Text>
              <Ionicons name={duaOpen ? 'chevron-up' : 'chevron-down'} size={18} color={paper.ink} />
            </Pressable>
            {duaOpen ? (
              <>
                <Text style={styles.arabic}>{IFTAR_DUA.arabic}</Text>
                {language === 'en' || language === 'hi' ? <Text style={styles.sub}>{IFTAR_DUA.transliteration}</Text> : null}
                <Text style={styles.sub}>{t(IFTAR_DUA.meaning)}</Text>
              </>
            ) : null}
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.title}>{t('ramadan.alerts')}</Text>
          {(['sehri', 'iftar'] as const).map((which) => {
            const on = alerts.includes(`ramadan:${which}`)
            return (
              <Pressable key={which} onPress={() => openAlert(which)} accessibilityRole="button" style={[styles.between, styles.line]}>
                <Text style={styles.rowText}>{t(which === 'sehri' ? 'timings.sehri' : 'timings.eftari')}</Text>
                <View style={styles.state}>
                  <Text style={[styles.stateText, on && styles.stateOn]}>{t(on ? 'home.on' : 'ramadan.off')}</Text>
                  <Ionicons name="notifications-outline" size={17} color={paper.ink} />
                </View>
              </Pressable>
            )
          })}
        </View>

        <MyFasts />

        <IftarNear mosques={mosques} today={today} time={day && table[day - 1] ? time(table[day - 1].iftar) : ''} />

        <View style={styles.card}>
          <Text style={styles.title}>{t('ramadan.taraweehNear')}</Text>
          <Text style={styles.sub}>{tonight ? t('ramadan.tonight', { night: tonight }) : t('ramadan.byTime')}</Text>
          {taraweeh.length === 0 ? <Text style={styles.empty}>{t('ramadan.noTaraweeh')}</Text> : null}
          {(allTaraweeh ? taraweeh : taraweeh.slice(0, TARAWEEH_SHOWN)).map(({ mosque, prayer, over }) => (
            <Pressable
              key={mosque.id}
              onPress={() => router.push(`/mosque/${mosque.id}`)}
              accessibilityRole="button"
              style={[styles.between, styles.line, over && styles.faded]}>
              <View style={styles.grow}>
                <Text style={styles.rowTitle} numberOfLines={2}>
                  {mosqueName(mosque)}
                </Text>
                <Text style={styles.sub}>
                  {over
                    ? t('ramadan.nightsDone', { nights: prayer.nights })
                    : t('ramadan.taraweehInfo', { distance: formatDistance(mosque.distance), rakahs: prayer.rakahs, nights: prayer.nights })}
                </Text>
              </View>
              <Text style={styles.time}>{formatClock(prayer.startTime)}</Text>
            </Pressable>
          ))}
          {taraweeh.length > TARAWEEH_SHOWN && !allTaraweeh ? (
            <Pressable onPress={() => setAllTaraweeh(true)} accessibilityRole="button" style={styles.soft}>
              <Text style={styles.softText}>{t('ramadan.showAll', { count: taraweeh.length })}</Text>
            </Pressable>
          ) : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.title}>{t('ramadan.table')}</Text>
          <Text style={styles.sub}>{placeName(config.city)}</Text>
          <View style={[styles.tableRow, styles.tableHead]}>
            <Text style={[styles.cell, styles.cellDay, styles.headText]}>{t('ramadan.dayHead')}</Text>
            <Text style={[styles.cell, styles.headText]}>{t('share.sehriEnds')}</Text>
            <Text style={[styles.cell, styles.headText]}>{t('timings.eftari')}</Text>
          </View>
          {rows.map((row) => (
            <View key={row.day} style={[styles.tableRow, row.day === day && styles.now]}>
              <Text style={[styles.cell, styles.cellDay]}>
                {`${digits(row.day)} · ${row.day === day ? t('cal.today') : short(row.date)}`}
                {row.day === 30 && !span.endKnown ? ' *' : ''}
              </Text>
              <Text style={[styles.cell, styles.bold]}>{time(row.sehri)}</Text>
              <Text style={[styles.cell, styles.bold]}>{time(row.iftar)}</Text>
            </View>
          ))}
          {rows.some((row) => row.day === 30) && !span.endKnown ? <Text style={styles.sub}>{t('ramadan.lastDay')}</Text> : null}
          <Pressable onPress={() => setWholeMonth((all) => !all)} accessibilityRole="button" style={styles.soft}>
            <Text style={styles.softText}>{t(wholeMonth ? 'ramadan.showWeek' : 'ramadan.showMonth')}</Text>
          </Pressable>
          <Pressable
            onPress={() =>
              void shareToWhatsApp(
                ramadanMessage(
                  lang,
                  config.city,
                  table.map((row) => ({ day: row.day, date: short(row.date), sehri: time(row.sehri), iftar: time(row.iftar) })),
                  { startKnown: span.confirmed, endKnown: span.endKnown },
                ),
              )
            }
            accessibilityRole="button"
            style={styles.soft}>
            <Ionicons name="logo-whatsapp" size={16} color={paper.ink} />
            <Text style={styles.softText}>{t('ramadan.shareTable')}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  const display = { fontFamily: 'Newsreader_600SemiBold' } as const
  return {
    page: { flex: 1, backgroundColor: paper.page },
    content: { padding: 16, gap: 12, width: '100%', maxWidth: 720, alignSelf: 'center' },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    hero: { backgroundColor: paper.hero, borderRadius: 24, padding: 18 },
    heroTitle: { ...display, fontSize: 23, color: paper.onHero, flexShrink: 1 },
    heroSub: { ...med, fontSize: 13.5, lineHeight: 19, color: paper.heroMuted, marginTop: 2 },
    count: { ...display, fontSize: 29, lineHeight: 36, color: paper.onHero, marginTop: 12 },
    heroTimes: { flexWrap: 'wrap', rowGap: 4, marginTop: 10 },
    heroTime: { ...bold, fontSize: 14, color: paper.onHero },
    card: { backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 20, padding: 16 },
    title: { ...display, fontSize: 21, color: paper.ink },
    sub: { ...med, fontSize: 13, lineHeight: 18, color: paper.muted, marginTop: 2 },
    empty: { ...med, fontSize: 14, lineHeight: 20, color: paper.muted, marginTop: 10 },
    line: { minHeight: 48, borderTopWidth: 1, borderTopColor: paper.line, marginTop: 8, paddingTop: 8 },
    faded: { opacity: 0.55 },
    grow: { flex: 1, minWidth: 0 },
    rowTitle: { ...bold, fontSize: 14.5, color: paper.ink },
    rowText: { ...med, fontSize: 14.5, color: paper.ink },
    state: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    stateText: { ...bold, fontSize: 13.5, color: paper.muted },
    stateOn: { color: mode === 'dark' ? '#9FE0C8' : '#1B5E52' },
    time: { ...bold, fontSize: 15, color: paper.ink },
    arabic: { fontSize: 23, lineHeight: 42, color: paper.ink, textAlign: 'center', writingDirection: 'rtl', marginVertical: 10 },
    tableRow: { flexDirection: 'row', alignItems: 'center', minHeight: 38, paddingHorizontal: 8, borderRadius: 10 },
    tableHead: { marginTop: 8 },
    headText: { ...bold, fontSize: 12.5, color: paper.muted },
    now: { backgroundColor: mode === 'dark' ? '#17382F' : '#E3EFEA' },
    cell: { ...med, flex: 1, fontSize: 13.5, color: paper.ink },
    cellDay: { flex: 1.35 },
    bold: { ...bold },
    soft: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, minHeight: 44, borderRadius: 999, backgroundColor: paper.chip, marginTop: 10 },
    softText: { ...bold, fontSize: 14, color: paper.ink },
  }
})
