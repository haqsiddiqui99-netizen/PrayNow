import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { publishEid, refreshEid, useEid } from '@/src/hooks/useEid'
import { saveMoonDate } from '@/src/services/eid'
import { daysUntil } from '@/src/utils/hijriCalendar'
import { dayOf } from '@/src/utils/ramadanDates'
import { isAppAdmin } from '@/src/utils/roles'

const OPENS_BEFORE = 10

const long = (ymd: string) => dayOf(ymd).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })

type Moon = { key: string; date: string; confirmed: boolean; days?: string[] }

/** The app owner confirms the first day of Ramadan and the day of Eid here once the moon is sighted. */
export default function MoonDatesScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { user } = useAuth()
  const router = useRouter()
  const isOwner = isAppAdmin(user)
  const { data } = useEid()
  const [loaded, setLoaded] = useState(false)

  useFocusEffect(
    useCallback(() => {
      if (isOwner) void refreshEid(true).finally(() => setLoaded(true))
      else router.replace('/admin')
    }, [isOwner, router]),
  )

  if (!data) {
    return (
      <View style={[styles.page, styles.content]}>
        {loaded ? <Text style={styles.sub}>Could not load the dates. Go back and try again.</Text> : <ActivityIndicator color={paper.ink} />}
      </View>
    )
  }

  const { ramadan, next } = data
  const count = data.mosques.length
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      {ramadan ? (
        <MoonCard key={ramadan.key} moon={ramadan} title="Ramadan" question="Once the moon is sighted, choose the first fast" />
      ) : null}
      {next ? (
        <MoonCard
          key={next.key}
          moon={next}
          title={next.kind === 'fitr' ? 'Eid al-Fitr' : 'Eid al-Adha'}
          question="Once the moon is sighted, choose the day"
          extra={data.eid ? `${count} ${count === 1 ? 'mosque has' : 'mosques have'} added times` : undefined}
        />
      ) : null}
      <Text style={styles.sub}>Dates open here 10 days before. Ramadan always has 29 or 30 days, so one date limits the other.</Text>
    </ScrollView>
  )
}

function MoonCard({ moon, title, question, extra }: { moon: Moon; title: string; question: string; extra?: string }) {
  const styles = useStyles()
  const [picked, setPicked] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const day = picked ?? moon.date
  const open = daysUntil(dayOf(moon.date)) <= OPENS_BEFORE
  const settled = moon.confirmed && day === moon.date

  const save = async () => {
    setBusy(true)
    setMessage('')
    try {
      const result = await saveMoonDate(moon.key, day)
      publishEid(result)
      setPicked(null)
      setMessage(result.notified ? `Confirmed. ${result.notified} followers were told about the new date.` : 'Confirmed. The app now shows this date.')
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.sub}>{`${moon.confirmed ? 'Confirmed' : 'Expected'}: ${long(moon.date)}`}</Text>
      {extra ? <Text style={styles.sub}>{extra}</Text> : null}
      {open && moon.days?.length ? (
        <>
          <Text style={styles.label}>{question}</Text>
          {moon.days.map((ymd) => {
            const on = ymd === day
            return (
              <Pressable key={ymd} onPress={() => setPicked(ymd)} accessibilityRole="radio" aria-checked={on} style={[styles.day, on && styles.dayOn]}>
                <Text style={[styles.dayText, on && styles.dayTextOn]}>{long(ymd)}</Text>
              </Pressable>
            )
          })}
          <Pressable onPress={() => void save()} disabled={busy || settled} accessibilityRole="button" style={[styles.save, (busy || settled) && styles.dim]}>
            <Text style={styles.saveText}>{busy ? 'Saving…' : settled ? 'Date confirmed' : 'Confirm this date'}</Text>
          </Pressable>
        </>
      ) : null}
      {message ? <Text style={styles.message}>{message}</Text> : null}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    page: { flex: 1, backgroundColor: paper.page },
    content: { padding: 16, gap: 12, width: '100%', maxWidth: 720, alignSelf: 'center' },
    card: { backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 20, padding: 16 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 24, color: paper.ink },
    sub: { ...med, fontSize: 14, lineHeight: 20, color: paper.muted, marginTop: 4 },
    label: { ...bold, fontSize: 14, color: paper.ink, marginTop: 18, marginBottom: 2 },
    day: { minHeight: 46, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 14, backgroundColor: paper.chip, marginTop: 8 },
    dayOn: { backgroundColor: paper.ink },
    dayText: { ...bold, fontSize: 14.5, color: paper.ink },
    dayTextOn: { color: paper.onInk },
    save: { alignItems: 'center', justifyContent: 'center', minHeight: 46, borderRadius: 23, backgroundColor: '#1B5E52', marginTop: 16 },
    saveText: { ...bold, fontSize: 15, color: '#FFFFFF' },
    dim: { opacity: 0.5 },
    message: { ...med, fontSize: 13.5, lineHeight: 19, color: paper.ink, marginTop: 12 },
  }
})
