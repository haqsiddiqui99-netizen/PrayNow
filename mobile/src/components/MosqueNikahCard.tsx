import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { ActivityIndicator, Linking, Pressable, Text, TextInput, View } from 'react-native'
import { EMPTY_WHEN, useNikahWhen, WhenFields, ymdOf } from '@/src/components/NikahWhen'
import { useSaveAfterTyping } from '@/src/components/PrayerTimeFields'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { acceptNikahOffer, askNikah, cancelNikah, fetchMyNikah, fetchNikahMosques, type MyNikah, type NikahMosque, type NikahWhen } from '@/src/services/nikah'
import type { Mosque } from '@/src/types'
import { confirmAction } from '@/src/utils/confirm'
import { onlyDigits } from '@/src/utils/donation'
import { openGoogleMaps } from '@/src/utils/maps'
import { dayOf, plusDays } from '@/src/utils/ramadanDates'

const STATUS = { waiting: 'nikah.waiting', offered: 'nikah.offered', confirmed: 'nikah.confirmed', declined: 'nikah.declined' } as const

/** A whole-day entry in Google Calendar: "after Asr" has no fixed clock time so far ahead. */
function calendarUrl(when: NikahWhen, title: string, details: string, place: string) {
  const flat = (date: Date) => ymdOf(date).replace(/-/g, '')
  const day = dayOf(when.day)
  const query = Object.entries({ action: 'TEMPLATE', text: title, dates: `${flat(day)}/${flat(plusDays(day, 1))}`, details, location: place })
  return `https://calendar.google.com/calendar/render?${query.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&')}`
}

/** Asking a mosque for a Nikah day, on its own page. Nothing when the mosque does not take requests and none was sent. */
export function MosqueNikahCard({ mosque }: { mosque: Mosque }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const router = useRouter()
  const { user } = useAuth()
  const { t, digits, mosqueName, mosqueAddress } = useLanguage()
  const whenText = useNikahWhen()
  const [offer, setOffer] = useState<NikahMosque | null>(null)
  const [mine, setMine] = useState<MyNikah[]>([])
  const [open, setOpen] = useState(false)
  const [when, setWhen] = useState(EMPTY_WHEN)
  const [needsImam, setNeedsImam] = useState(true)
  const [guests, setGuests] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const signedIn = Boolean(user)
  const id = String(mosque.id)

  const load = useCallback(async () => {
    const list = await fetchNikahMosques()
    setOffer(list.find((row) => row.mosqueId === id) ?? null)
  }, [id])
  useFocusEffect(
    useCallback(() => {
      let alive = true
      void load().catch(() => {})
      if (!signedIn) setMine([])
      else
        fetchMyNikah()
          .then((rows) => alive && setMine(rows))
          .catch(() => {})
      return () => {
        alive = false
      }
    }, [load, signedIn]),
  )

  const run = async (work: () => Promise<MyNikah[]>) => {
    setBusy(true)
    setError('')
    try {
      setMine(await work())
      setOpen(false)
      setWhen(EMPTY_WHEN)
      setNote('')
    } catch (e) {
      setError(e instanceof Error ? e.message : t('auth.failed'))
      // The mosque may have answered, or cancelled its offer, since.
      void fetchMyNikah().then(setMine).catch(() => {})
    } finally {
      setBusy(false)
      void load().catch(() => {})
    }
  }
  // A time still being typed counts too.
  const send = useSaveAfterTyping(() => {
    if (!when.day) return setError(t('nikah.needDay'))
    void run(() => askNikah(id, { ...when, needsImam, guests: Number(guests), note: note.trim() }))
  })

  const today = ymdOf(new Date())
  const here = mine.filter((row) => row.mosqueId === id && (row.day >= today || (row.offer !== null && row.offer.day >= today)))
  const live = here.find((row) => row.status !== 'declined')
  // The latest "no" stays in view until they ask again.
  const row = live ?? here[0]
  if (!offer && !row) return null

  const cancel = async (request: MyNikah) => {
    if (await confirmAction(t('nikah.cancel'), t('nikah.cancelAsk'), t('nikah.cancel'), t('itikaf.keep'))) await run(() => cancelNikah(request.id))
  }
  const openCalendar = (request: MyNikah) =>
    void Linking.openURL(calendarUrl(request, `${t('nikah.word')} · ${mosqueName(mosque)}`, whenText(request), mosqueAddress(mosque))).catch(() => setError(t('auth.failed')))

  const needs = offer?.needs.split('\n').filter(Boolean) ?? []
  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t('nikah.title')}</Text>

      {row ? (
        <View style={styles.box}>
          <Text style={styles.status}>{t(STATUS[row.status])}</Text>
          <Text style={styles.line}>{whenText(row.offer ?? row)}</Text>
          {row.status === 'offered' ? (
            <Pressable onPress={() => void run(() => acceptNikahOffer(row.id))} disabled={busy} accessibilityRole="button" style={[styles.main, busy && styles.dim]}>
              <Text style={styles.mainText}>{t('nikah.accept')}</Text>
            </Pressable>
          ) : null}
          {row.status === 'confirmed' ? (
            <View style={styles.pair}>
              <Pressable onPress={() => openCalendar(row)} accessibilityRole="link" style={[styles.soft, styles.grow]}>
                <Text style={styles.softText}>{t('nikah.calendar')}</Text>
              </Pressable>
              <Pressable onPress={() => void openGoogleMaps(mosque)} accessibilityRole="link" style={[styles.soft, styles.grow]}>
                <Text style={styles.softText}>{t('mosque.directionsBtn')}</Text>
              </Pressable>
            </View>
          ) : null}
          {live ? (
            <Pressable onPress={() => void cancel(live)} disabled={busy} accessibilityRole="button" style={styles.plain}>
              <Text style={styles.link}>{t('nikah.cancel')}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {offer ? (
        <>
          {needs.length || offer.fee ? <Text style={styles.label}>{t('nikah.asksFor')}</Text> : null}
          {needs.map((line, i) => (
            <View key={i} style={styles.need}>
              <Ionicons name="checkmark" size={16} color={paper.muted} />
              <Text style={[styles.line, styles.grow]}>{line}</Text>
            </View>
          ))}
          {offer.fee ? <Text style={styles.line}>{t('nikah.feePay', { amount: `₹${digits(offer.fee.toLocaleString('en-IN'))}` })}</Text> : null}
          <Text style={styles.sub}>{t('nikah.papers')}</Text>
        </>
      ) : null}

      {offer && !live && !open ? (
        <Pressable onPress={() => (signedIn ? setOpen(true) : router.push('/login'))} accessibilityRole="button" style={styles.main}>
          <Text style={styles.mainText}>{t(signedIn ? 'nikah.ask' : 'nikah.signIn')}</Text>
        </Pressable>
      ) : null}
      {offer && !live && open ? (
        <>
          <Text style={styles.label}>{t('nikah.chooseDay')}</Text>
          <WhenFields
            value={when}
            busy={offer.busy}
            onChange={(next) => {
              setWhen(next)
              setError('')
            }}
          />
          {offer.hasImam ? (
            <>
              <Text style={styles.label}>{t('mosque.imam')}</Text>
              <View style={styles.pair} accessibilityRole="radiogroup">
                {[true, false].map((value) => (
                  <Pressable
                    key={String(value)}
                    onPress={() => setNeedsImam(value)}
                    accessibilityRole="radio"
                    aria-checked={needsImam === value}
                    style={[styles.chip, styles.grow, needsImam === value && styles.chipOn]}>
                    <Text style={[styles.softText, needsImam === value && styles.chipTextOn]}>{t(value ? 'nikah.theirImam' : 'nikah.ownImam')}</Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : (
            <Text style={styles.sub}>{t('nikah.noImam')}</Text>
          )}
          <TextInput
            style={styles.input}
            value={guests}
            onChangeText={(text) => setGuests(onlyDigits(text, 4))}
            keyboardType="number-pad"
            placeholder={t('nikah.guestsPh')}
            placeholderTextColor={paper.muted}
            accessibilityLabel={t('nikah.guestsPh')}
          />
          <TextInput
            style={styles.input}
            value={note}
            onChangeText={setNote}
            placeholder={t('nikah.notePh')}
            placeholderTextColor={paper.muted}
            maxLength={200}
            multiline
          />
          <Text style={styles.sub}>{t('nikah.privacy')}</Text>
          <Pressable onPress={send} disabled={busy} accessibilityRole="button" style={[styles.main, busy && styles.dim]}>
            {busy ? <ActivityIndicator color={paper.onInk} /> : <Text style={styles.mainText}>{t('class.send')}</Text>}
          </Pressable>
          <Pressable onPress={() => setOpen(false)} disabled={busy} accessibilityRole="button" style={styles.plain}>
            <Text style={styles.softText}>{t('admin.cancel')}</Text>
          </Pressable>
        </>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    card: { backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 20, padding: 16 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 21, color: paper.ink },
    box: { borderRadius: 16, borderWidth: 1, borderColor: paper.line, padding: 14, marginTop: 10 },
    status: { ...bold, fontSize: 15, lineHeight: 21, color: paper.ink },
    label: { ...bold, fontSize: 14.5, color: paper.ink, marginTop: 14 },
    line: { ...med, fontSize: 14, lineHeight: 20, color: paper.ink, marginTop: 4 },
    need: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    sub: { ...med, fontSize: 13, lineHeight: 18, color: paper.muted, marginTop: 8 },
    grow: { flex: 1, minWidth: 0 },
    pair: { flexDirection: 'row', gap: 8, marginTop: 10 },
    chip: { minHeight: 42, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: paper.chip },
    chipOn: { backgroundColor: paper.ink },
    chipTextOn: { color: paper.onInk },
    input: { ...med, fontSize: 14, color: paper.ink, backgroundColor: paper.chip, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, marginTop: 10 },
    main: { alignItems: 'center', justifyContent: 'center', minHeight: 46, borderRadius: 999, backgroundColor: paper.ink, marginTop: 12 },
    mainText: { ...bold, fontSize: 14.5, color: paper.onInk },
    soft: { alignItems: 'center', justifyContent: 'center', minHeight: 44, paddingHorizontal: 10, borderRadius: 999, backgroundColor: paper.chip },
    softText: { ...bold, fontSize: 13.5, color: paper.ink, textAlign: 'center' },
    plain: { alignItems: 'center', justifyContent: 'center', minHeight: 42 },
    link: { ...bold, fontSize: 13.5, color: paper.muted, textDecorationLine: 'underline' },
    dim: { opacity: 0.6 },
    error: { ...med, fontSize: 13, lineHeight: 18, color: mode === 'dark' ? '#FF9A8F' : '#8C1D18', marginTop: 8 },
  }
})
