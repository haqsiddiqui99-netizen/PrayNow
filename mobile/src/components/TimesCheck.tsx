import { Ionicons } from '@expo/vector-icons'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useRouter } from 'expo-router'
import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { useMosqueNotify } from '@/src/context/MosqueNotifyContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { jamatMinutes } from '@/src/hooks/useEid'
import { useSharedNow } from '@/src/hooks/useSharedNow'
import { confirmTimes, fetchTimeAnswers, sendTimeAnswer, type TimeAnswers } from '@/src/services/timesCheck'
import type { Mosque, PrayerName } from '@/src/types'
import { getJumaSessions } from '@/src/utils/jumaTimings'
import { shortDate } from '@/src/utils/timeAgo'

const PRAYERS: PrayerName[] = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']
const DAY_MS = 24 * 60 * 60 * 1000
/** Admins are asked after 30 days. People see the amber label only if that brought no answer. */
const DUE_DAYS = 30
const OLD_DAYS = 45

const daysSince = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / DAY_MS))
/** Maghrib that follows sunset is worked out by the app, so there is nothing to check. */
const jamatOf = (mosque: Mosque, prayer: PrayerName) =>
  prayer === 'Maghrib' && mosque.maghribOffsetMinutes != null ? '' : mosque.timings?.[prayer]?.jamat || ''
export const hasTimes = (mosque: Mosque) => PRAYERS.some((prayer) => jamatOf(mosque, prayer))

/** "Times checked 3 days ago" on a mosque's card, amber when that is long ago. */
export function TimesCheckedTag({ mosque, oldOnly = false }: { mosque: Mosque; oldOnly?: boolean }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t } = useLanguage()
  if (!hasTimes(mosque)) return null
  const checked = mosque.timesCheckedAt
  const days = checked ? daysSince(checked) : mosque.timesWatchedFrom ? daysSince(mosque.timesWatchedFrom) : 0
  // No date yet: say nothing until the mosque had time to check.
  if (!checked && days < DUE_DAYS) return null
  const old = !checked || days > OLD_DAYS
  if (oldOnly && !old) return null
  const visitor = Boolean(checked) && !old && mosque.timesFromVisitor === true
  const label = !checked
    ? t('checked.never')
    : old
      ? t('checked.old', { count: Math.round(days / 30) })
      : visitor
        ? t('seen.tag', { date: shortDate(checked) })
        : days === 0
          ? t('checked.today')
          : days === 1
            ? t('checked.yesterday')
            : t('checked.days', { count: days })
  const color = old ? (mode === 'dark' ? '#F2C36B' : '#75500F') : mode === 'dark' ? '#9FE0C8' : '#1B5E52'
  return (
    <View style={[styles.tag, old ? styles.tagOld : styles.tagGood]}>
      <Ionicons name={old ? 'time-outline' : visitor ? 'person-outline' : 'checkmark'} size={13} color={color} />
      <Text style={[styles.tagText, { color }]}>{label}</Text>
    </View>
  )
}

const ASKED_KEY = 'praynow.timeAsk.v1'
/** Asked while the jamaat is fresh in mind: from 10 minutes to 4 hours after it. */
const ASK_FROM_MIN = 10
const ASK_TO_MIN = 240

function justPrayed(mosque: Mosque, now: Date): { prayer: PrayerName; jamat: string } | null {
  const minute = now.getHours() * 60 + now.getMinutes()
  for (const prayer of [...PRAYERS].reverse()) {
    const jamat = jamatOf(mosque, prayer)
    const at = jamat ? jamatMinutes(jamat) : 0
    if (!at || (prayer === 'Dhuhr' && now.getDay() === 5)) continue
    const passed = minute - at
    if (passed >= ASK_FROM_MIN && passed <= ASK_TO_MIN) return { prayer, jamat }
  }
  return null
}

/** One small question for people who follow the mosque, unless its times were checked this week. */
export function TimeQuestion({ mosque, onWrong }: { mosque: Mosque; onWrong: (prayer: PrayerName) => void }) {
  const styles = useStyles()
  const { t, prayerName, formatClock } = useLanguage()
  const { user } = useAuth()
  const { isSubscribed } = useMosqueNotify()
  const now = useSharedNow()
  // When this phone may ask again, by mosque. Null until read.
  const [quiet, setQuiet] = useState<Record<string, number> | null>(null)

  useEffect(() => {
    let alive = true
    AsyncStorage.getItem(ASKED_KEY)
      .then((raw) => alive && setQuiet(raw ? JSON.parse(raw) : {}))
      .catch(() => alive && setQuiet({}))
    return () => {
      alive = false
    }
  }, [])

  const fresh = mosque.timesCheckedAt != null && daysSince(mosque.timesCheckedAt) < 7
  if (!user || !quiet || fresh || !isSubscribed(mosque.id) || (quiet[mosque.id] ?? 0) > now.getTime()) return null
  const asked = justPrayed(mosque, now)
  if (!asked) return null

  const done = (days: number) => {
    const next = { ...quiet, [mosque.id]: Date.now() + days * DAY_MS }
    setQuiet(next)
    void AsyncStorage.setItem(ASKED_KEY, JSON.stringify(next)).catch(() => {})
  }
  const answer = (right: boolean) => {
    done(14)
    void sendTimeAnswer(mosque.id, { ...asked, right }).catch(() => {})
    if (right) showToast(t('checked.thanks'), 'checkmark-circle')
    else onWrong(asked.prayer)
  }
  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t('checked.ask', { prayer: prayerName(asked.prayer), time: formatClock(asked.jamat) })}</Text>
      <View style={styles.pair}>
        <Pressable onPress={() => answer(true)} accessibilityRole="button" style={[styles.btn, styles.main]}>
          <Text style={[styles.btnText, styles.mainText]}>{t('checked.yes')}</Text>
        </Pressable>
        <Pressable onPress={() => answer(false)} accessibilityRole="button" style={styles.btn}>
          <Text style={styles.btnText}>{t('checked.no')}</Text>
        </Pressable>
      </View>
      <Pressable onPress={() => done(1)} accessibilityRole="button" style={styles.skip}>
        <Text style={styles.sub}>{t('checked.notThere')}</Text>
      </Pressable>
    </View>
  )
}

const jumaTimes = (mosque: Mosque) =>
  getJumaSessions(mosque.jumaTimings, '')
    .map((session) => session.namaz)
    .filter(Boolean)

/** True when nobody has confirmed this mosque's times for a while. */
export const timesDue = (mosque: Mosque) =>
  mosque.timesWatchedFrom !== undefined &&
  (hasTimes(mosque) || jumaTimes(mosque).length > 0) &&
  (!mosque.timesCheckedAt || mosque.timesFromVisitor === true || daysSince(mosque.timesCheckedAt) >= DUE_DAYS)

/** For the mosque's own admins once its times are due: one tap says they are still right. */
export function TimesCheckCard({
  mosque,
  ask = false,
  onChecked,
  Box,
}: {
  mosque: Mosque
  /** Also asks before the times are due, for the weekly check towards a certificate. */
  ask?: boolean
  onChecked: (at: string) => void
  Box: ComponentType<{ children: ReactNode }>
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const router = useRouter()
  const { t, prayerName, formatClock } = useLanguage()
  const [answers, setAnswers] = useState<TimeAnswers | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const juma = jumaTimes(mosque)
  const due = timesDue(mosque) || (ask && (hasTimes(mosque) || juma.length > 0))

  useEffect(() => {
    if (!due) return
    let alive = true
    fetchTimeAnswers(mosque.id)
      .then((result) => alive && setAnswers(result))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [due, mosque.id])

  if (!due) return null

  const confirm = async () => {
    setBusy(true)
    setError('')
    try {
      const { timesCheckedAt } = await confirmTimes(mosque.id)
      showToast(t('checked.saved'), 'checkmark-circle')
      onChecked(timesCheckedAt)
      setBusy(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('auth.failed'))
      setBusy(false)
    }
  }
  const rows = [
    ...PRAYERS.map((prayer) => [prayerName(prayer), jamatOf(mosque, prayer)] as const).filter(([, time]) => time),
    ...juma.map((time) => [prayerName('Juma'), time] as const),
  ]
  return (
    <Box>
      <Text style={styles.title}>{t('checked.stillRight')}</Text>
      <Text style={styles.sub}>{t('checked.jamaatTimes')}</Text>
      <View style={styles.times}>
        {rows.map(([name, time], i) => (
          <View key={i} style={styles.time}>
            <Text style={styles.sub}>{name}</Text>
            <Text style={styles.clock}>{formatClock(time)}</Text>
          </View>
        ))}
      </View>
      {answers && answers.yes + answers.no > 0 ? (
        <Text style={[styles.sub, styles.answers]}>{t('checked.answers', { yes: answers.yes, no: answers.no })}</Text>
      ) : null}
      <View style={styles.pair}>
        <Pressable onPress={() => void confirm()} disabled={busy} accessibilityRole="button" style={[styles.btn, styles.main, busy && styles.dim]}>
          {busy ? <ActivityIndicator color={paper.onInk} /> : <Text style={[styles.btnText, styles.mainText]}>{t('checked.allRight')}</Text>}
        </Pressable>
        <Pressable onPress={() => router.push(`/admin/mosque/${mosque.id}/timings`)} disabled={busy} accessibilityRole="button" style={styles.btn}>
          <Text style={styles.btnText}>{t('checked.change')}</Text>
        </Pressable>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </Box>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    tag: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, marginTop: 2 },
    tagGood: { backgroundColor: dark ? '#17382F' : '#E3EFEA' },
    tagOld: { backgroundColor: dark ? '#3A2E12' : '#FBF0D9' },
    tagText: { ...bold, fontSize: 12, flexShrink: 1 },
    card: { backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 20, padding: 16 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 21, lineHeight: 26, color: paper.ink },
    sub: { ...med, fontSize: 13, lineHeight: 18, color: paper.muted },
    times: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
    time: { minWidth: 88, flexGrow: 1, backgroundColor: paper.chip, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
    clock: { ...bold, fontSize: 15, color: paper.ink },
    answers: { marginTop: 10 },
    pair: { flexDirection: 'row', gap: 8, marginTop: 14 },
    btn: { flex: 1, minHeight: 46, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, borderRadius: 999, backgroundColor: paper.chip },
    btnText: { ...bold, fontSize: 14, color: paper.ink, textAlign: 'center' },
    main: { backgroundColor: paper.ink },
    mainText: { color: paper.onInk },
    skip: { alignItems: 'center', justifyContent: 'center', minHeight: 40, marginTop: 4, marginBottom: -8 },
    dim: { opacity: 0.6 },
    error: { ...med, fontSize: 13, lineHeight: 18, color: dark ? '#FF9A8F' : '#8C1D18', marginTop: 8 },
  }
})
