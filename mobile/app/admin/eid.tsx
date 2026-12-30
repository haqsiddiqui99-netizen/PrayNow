import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { dayOf, publishEid, refreshEid, useEid } from '@/src/hooks/useEid'
import { saveEidDate } from '@/src/services/eid'
import { daysUntil } from '@/src/utils/hijriCalendar'
import { isAppAdmin } from '@/src/utils/roles'

const NAME = { fitr: 'Eid al-Fitr', adha: 'Eid al-Adha' }

const ymdOf = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
const long = (date: Date) => date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })

/** The app owner confirms the day of Eid here once the moon is sighted. */
export default function EidDateScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { user } = useAuth()
  const router = useRouter()
  const isOwner = isAppAdmin(user)
  const { data, eid } = useEid()
  const [loaded, setLoaded] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useFocusEffect(
    useCallback(() => {
      if (isOwner) void refreshEid(true).finally(() => setLoaded(true))
      else router.replace('/admin')
    }, [isOwner, router]),
  )

  if (!data) {
    return (
      <View style={[styles.page, styles.content]}>
        {loaded ? <Text style={styles.sub}>Could not load the date. Go back and try again.</Text> : <ActivityIndicator color={paper.ink} />}
      </View>
    )
  }

  const next = eid ?? data.next
  const day = picked ?? eid?.date ?? ''
  // The moon moves Eid by a day at most, so these are enough.
  const days = eid
    ? [-1, 0, 1].map((offset) => {
        const date = dayOf(eid.expected)
        date.setDate(date.getDate() + offset)
        return date
      }).filter((date) => daysUntil(date) >= 0)
    : []

  const save = async () => {
    if (!eid) return
    setBusy(true)
    setMessage('')
    try {
      const result = await saveEidDate(eid.key, day)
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
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={styles.title}>{next ? NAME[next.kind] : 'Eid'}</Text>
        {next ? <Text style={styles.sub}>{`${next.confirmed ? 'Confirmed' : 'Expected'}: ${long(dayOf(next.date))}`}</Text> : null}
        {eid ? (
          <>
            <Text style={styles.sub}>{`${data.mosques.length} ${data.mosques.length === 1 ? 'mosque has' : 'mosques have'} added times`}</Text>
            <Text style={styles.label}>Once the moon is sighted, choose the day</Text>
            {days.map((date) => {
              const ymd = ymdOf(date)
              const on = ymd === day
              return (
                <Pressable key={ymd} onPress={() => setPicked(ymd)} accessibilityRole="radio" aria-checked={on} style={[styles.day, on && styles.dayOn]}>
                  <Text style={[styles.dayText, on && styles.dayTextOn]}>{long(date)}</Text>
                </Pressable>
              )
            })}
            <Pressable
              onPress={() => void save()}
              disabled={busy || (eid.confirmed && day === eid.date)}
              accessibilityRole="button"
              style={[styles.save, (busy || (eid.confirmed && day === eid.date)) && styles.dim]}>
              <Text style={styles.saveText}>{busy ? 'Saving…' : eid.confirmed && day === eid.date ? 'Date confirmed' : 'Confirm this date'}</Text>
            </Pressable>
          </>
        ) : (
          <Text style={styles.sub}>You can confirm the date here from 10 days before Eid. Mosques can add their times from then too.</Text>
        )}
        {message ? <Text style={styles.message}>{message}</Text> : null}
      </View>
    </ScrollView>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    page: { flex: 1, backgroundColor: paper.page },
    content: { padding: 16, width: '100%', maxWidth: 720, alignSelf: 'center' },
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
