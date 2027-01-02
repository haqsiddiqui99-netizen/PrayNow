import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native'
import { GiveIftar } from '@/src/components/GiveIftar'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { refreshEid } from '@/src/hooks/useEid'
import { useRamadan } from '@/src/hooks/useRamadan'
import { STAY, useIftarText, useRamadanBoards } from '@/src/hooks/useRamadanBoards'
import { askItikaf, cancelItikaf, fetchMyItikaf, type ItikafStay, type MosqueBoard, type MyItikaf } from '@/src/services/ramadanBoard'
import type { Mosque } from '@/src/types'
import { freeDays } from '@/src/utils/iftarDays'
import { openGoogleMaps } from '@/src/utils/maps'
import { confirmAction } from '@/src/utils/confirm'

const IFTAR_SHOWN = 5

/** Who gives this day's iftar, when they chose to show their names. */
const givenBy = (board: MosqueBoard, day: number) => (board.give?.names ?? []).filter((row) => row.day === day).map((row) => row.name).join(', ')

/** Fitrah, iftar, itikaf and khatam on a mosque's own page. Nothing when the mosque added none, or outside Ramadan. */
export function MosqueRamadanCard({ mosqueId }: { mosqueId: string }) {
  const styles = useStyles()
  const { t } = useLanguage()
  const iftarText = useIftarText()
  const { day } = useRamadan()
  const board = useRamadanBoards().find((row) => row.mosqueId === String(mosqueId))
  if (!board) return null
  const iftar = board.iftar === 'none' ? null : iftarText(board)
  const from = givenBy(board, day)
  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t('board.title')}</Text>
      <View style={styles.rows}>
        {iftar ? <Row icon="restaurant-outline" label={t('board.iftar')} value={iftar.when} note={[iftar.who, board.iftarNote, from ? t('give.from', { name: from }) : ''].filter(Boolean).join(' · ')} /> : null}
        {board.khatamNight ? <Row icon="book-outline" label={t('board.khatam')} value={t('board.night', { night: board.khatamNight })} /> : null}
        {board.itikaf === 'ask' ? <Row icon="moon-outline" label={t('itikaf.title')} value={t('itikaf.askMosque')} note={board.itikafNote} /> : null}
        {board.fitrah ? <Fitrah amount={board.fitrah} /> : null}
      </View>
      {board.give ? <GiveIftar mosqueId={board.mosqueId} give={board.give} /> : null}
      {board.itikaf === 'places' ? <Itikaf board={board} /> : null}
    </View>
  )
}

function Row({ icon, label, value, note }: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string; note?: string }) {
  const styles = useStyles()
  const { mode } = useTheme()
  return (
    <View style={styles.row}>
      <Ionicons name={icon} size={18} color={paperColors(mode).muted} />
      <View style={styles.grow}>
        <View style={styles.between}>
          <Text style={styles.rowText}>{label}</Text>
          <Text style={styles.value}>{value}</Text>
        </View>
        {note ? <Text style={styles.sub}>{note}</Text> : null}
      </View>
    </View>
  )
}

/** The amount for one person, and for everyone at home. */
function Fitrah({ amount }: { amount: number }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t, digits } = useLanguage()
  const [people, setPeople] = useState(1)
  const rupees = (n: number) => `₹${digits(n.toLocaleString('en-IN'))}`
  const step = (by: number) => setPeople((n) => Math.min(50, Math.max(1, n + by)))
  return (
    <>
      <Row icon="cash-outline" label={t('board.fitrah')} value={t('board.perPerson', { amount: rupees(amount) })} note={t('board.fitrahWhen')} />
      <View style={styles.family}>
        <Text style={[styles.rowText, styles.grow]}>{t('board.people')}</Text>
        <Pressable onPress={() => step(-1)} hitSlop={4} accessibilityRole="button" accessibilityLabel={t('board.fewer')} style={styles.step}>
          <Ionicons name="remove" size={18} color={paper.ink} />
        </Pressable>
        <Text style={styles.people}>{digits(people)}</Text>
        <Pressable onPress={() => step(1)} hitSlop={4} accessibilityRole="button" accessibilityLabel={t('board.more')} style={styles.step}>
          <Ionicons name="add" size={18} color={paper.ink} />
        </Pressable>
        <Text style={styles.total} aria-live="polite">
          {rupees(people * amount)}
        </Text>
      </View>
    </>
  )
}

/** Places left, and asking for one. Only that mosque's admins see who asked. */
function Itikaf({ board }: { board: MosqueBoard }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const router = useRouter()
  const { t } = useLanguage()
  const { user } = useAuth()
  const [mine, setMine] = useState<MyItikaf[]>([])
  const [open, setOpen] = useState(false)
  const [stay, setStay] = useState<ItikafStay>('ten')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const signedIn = Boolean(user)

  useFocusEffect(
    useCallback(() => {
      let alive = true
      if (!signedIn) setMine([])
      else
        fetchMyItikaf()
          .then((rows) => alive && setMine(rows))
          .catch(() => {})
      return () => {
        alive = false
      }
    }, [signedIn]),
  )

  const run = async (work: () => Promise<MyItikaf[]>) => {
    setBusy(true)
    setError('')
    try {
      setMine(await work())
      setOpen(false)
      setNote('')
    } catch (e) {
      setError(e instanceof Error ? e.message : t('auth.failed'))
    } finally {
      setBusy(false)
      void refreshEid(true)
    }
  }
  const cancel = async (id: string) => {
    if (await confirmAction(t('itikaf.cancel'), t('itikaf.cancelAsk'), t('itikaf.cancel'), t('itikaf.keep'))) await run(() => cancelItikaf(id))
  }

  const here = mine.find((row) => row.mosqueId === board.mosqueId)
  const elsewhere = mine.find((row) => row.mosqueId !== board.mosqueId && row.status !== 'declined')
  const left = board.itikafLeft
  return (
    <View style={styles.itikaf}>
      <View style={styles.between}>
        <Text style={styles.label}>{t('itikaf.title')}</Text>
        <Text style={[styles.tag, left ? styles.tagGood : styles.tagFull]}>
          {left ? t('itikaf.left', { left, places: board.itikafPlaces }) : t('itikaf.full')}
        </Text>
      </View>
      {board.itikafNote ? <Text style={styles.sub}>{board.itikafNote}</Text> : null}

      {here ? (
        <>
          <Text style={styles.status}>
            {t(here.status === 'accepted' ? 'itikaf.accepted' : here.status === 'declined' ? 'itikaf.declined' : 'itikaf.waiting')}
          </Text>
          {here.status !== 'declined' ? (
            <Pressable onPress={() => void cancel(here.id)} disabled={busy} accessibilityRole="button" style={[styles.soft, busy && styles.dim]}>
              <Text style={styles.softText}>{t('itikaf.cancel')}</Text>
            </Pressable>
          ) : null}
        </>
      ) : elsewhere ? (
        <Text style={styles.sub}>{t('itikaf.elsewhere', { mosque: elsewhere.mosqueName })}</Text>
      ) : left && !open ? (
        <Pressable onPress={() => (signedIn ? setOpen(true) : router.push('/login'))} accessibilityRole="button" style={styles.main}>
          <Text style={styles.mainText}>{t(signedIn ? 'itikaf.ask' : 'itikaf.signIn')}</Text>
        </Pressable>
      ) : open ? (
        <>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {(['ten', 'some'] as const).map((value) => (
              <Pressable
                key={value}
                onPress={() => setStay(value)}
                accessibilityRole="radio"
                aria-checked={stay === value}
                style={[styles.chip, stay === value && styles.chipOn]}>
                <Text style={[styles.chipText, stay === value && styles.chipTextOn]}>{t(STAY[value])}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            style={styles.input}
            value={note}
            onChangeText={setNote}
            placeholder={t(stay === 'some' ? 'itikaf.whichDays' : 'itikaf.notePh')}
            placeholderTextColor={paper.muted}
            maxLength={200}
            multiline
          />
          <Text style={styles.sub}>{t('itikaf.privacy')}</Text>
          <Pressable onPress={() => void run(() => askItikaf(board.mosqueId, stay, note.trim()))} disabled={busy} accessibilityRole="button" style={[styles.main, busy && styles.dim]}>
            {busy ? <ActivityIndicator color={paper.onInk} /> : <Text style={styles.mainText}>{t('itikaf.send')}</Text>}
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

/** Mosques serving iftar, today's first and then the nearest. On the Ramadan page. */
/** `time` is today's iftar, in Ramadan. */
export function IftarNear({ mosques, today, time }: { mosques: Mosque[]; today: Date; time: string }) {
  const styles = useStyles()
  const paper = paperColors(useTheme().mode)
  const { day } = useRamadan()
  const router = useRouter()
  const { t, digits, mosqueName, formatDistance } = useLanguage()
  const iftarText = useIftarText()
  const boards = useRamadanBoards()
  const [all, setAll] = useState(false)
  const weekday = today.getDay()
  const rows = mosques
    .flatMap((mosque) => {
      const board = boards.find((row) => row.mosqueId === String(mosque.id))
      if (!board || board.iftar === 'none') return []
      return [{ mosque, board, now: board.iftar === 'daily' || board.iftarDays.includes(weekday) }]
    })
    .sort((a, b) => Number(b.now) - Number(a.now) || a.mosque.distance - b.mosque.distance)
  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t('board.iftarNear')}</Text>
      {rows.length === 0 ? <Text style={styles.sub}>{t('board.noIftar')}</Text> : time ? <Text style={styles.sub}>{t('ramadan.iftarAt', { time })}</Text> : null}
      {(all ? rows : rows.slice(0, IFTAR_SHOWN)).map(({ mosque, board, now }) => {
        const { when, who } = iftarText(board)
        const from = now ? givenBy(board, day) : ''
        const free = board.give ? freeDays(board.give, day) : 0
        return (
          <View key={mosque.id} style={styles.row}>
            <Pressable onPress={() => router.push(`/mosque/${mosque.id}`)} accessibilityRole="button" style={styles.grow}>
              <Text style={styles.name} numberOfLines={2}>
                {mosqueName(mosque)}
              </Text>
              <Text style={styles.sub}>{`${formatDistance(mosque.distance)} · ${when} · ${who}`}</Text>
              {board.iftarNote ? <Text style={styles.sub}>{board.iftarNote}</Text> : null}
              {from ? <Text style={styles.sub}>{t('give.from', { name: from })}</Text> : null}
              {free ? <Text style={styles.free}>{t('give.freeLine', { count: digits(free) })}</Text> : null}
            </Pressable>
            <Pressable
              onPress={() => void openGoogleMaps(mosque).catch(() => {})}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel={`${t('halal.directions')}, ${mosqueName(mosque)}`}
              style={({ pressed }) => [styles.way, pressed && styles.dim]}>
              <Ionicons name="navigate-outline" size={18} color={paper.ink} />
            </Pressable>
          </View>
        )
      })}
      {rows.length > IFTAR_SHOWN && !all ? (
        <Pressable onPress={() => setAll(true)} accessibilityRole="button" style={styles.soft}>
          <Text style={styles.softText}>{t('ramadan.showAll', { count: rows.length })}</Text>
        </Pressable>
      ) : null}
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
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 21, color: paper.ink },
    rows: { marginTop: 8 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 48, paddingVertical: 8, borderTopWidth: 1, borderTopColor: paper.line },
    grow: { flex: 1, minWidth: 0 },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    rowText: { ...med, fontSize: 14.5, color: paper.ink, flexShrink: 0 },
    value: { ...bold, fontSize: 14.5, color: paper.ink, flexShrink: 1, textAlign: 'right' },
    name: { ...bold, fontSize: 14.5, color: paper.ink },
    free: { ...bold, fontSize: 13, lineHeight: 18, color: dark ? '#9FE0C8' : '#1B5E52', marginTop: 2 },
    way: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    sub: { ...med, fontSize: 13, lineHeight: 18, color: paper.muted, marginTop: 2 },
    family: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 12, borderRadius: 14, backgroundColor: paper.chip },
    step: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.card },
    people: { ...bold, minWidth: 22, textAlign: 'center', fontSize: 15, color: paper.ink },
    total: { ...bold, minWidth: 62, textAlign: 'right', fontSize: 16, color: paper.ink },
    itikaf: { borderTopWidth: 1, borderTopColor: paper.line, marginTop: 10, paddingTop: 12 },
    label: { ...bold, fontSize: 15.5, color: paper.ink },
    tag: { ...bold, fontSize: 12, paddingHorizontal: 11, paddingVertical: 4, borderRadius: 999, overflow: 'hidden' },
    tagGood: { backgroundColor: dark ? '#17382F' : '#E3EFEA', color: dark ? '#9FE0C8' : '#1B5E52' },
    tagFull: { backgroundColor: paper.chip, color: paper.muted },
    status: { ...bold, fontSize: 14, lineHeight: 20, color: paper.ink, marginTop: 10 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
    chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 15, borderRadius: 999, backgroundColor: paper.chip },
    chipOn: { backgroundColor: paper.ink },
    chipText: { ...bold, fontSize: 13.5, color: paper.ink },
    chipTextOn: { color: paper.onInk },
    input: { ...med, fontSize: 14, color: paper.ink, backgroundColor: paper.chip, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, marginTop: 10, marginBottom: 6 },
    main: { alignItems: 'center', justifyContent: 'center', minHeight: 46, borderRadius: 999, backgroundColor: paper.ink, marginTop: 12 },
    mainText: { ...bold, fontSize: 14.5, color: paper.onInk },
    soft: { alignItems: 'center', justifyContent: 'center', minHeight: 44, borderRadius: 999, backgroundColor: paper.chip, marginTop: 10 },
    softText: { ...bold, fontSize: 14, color: paper.ink },
    plain: { alignItems: 'center', justifyContent: 'center', minHeight: 42 },
    dim: { opacity: 0.6 },
    error: { ...med, fontSize: 13, lineHeight: 18, color: dark ? '#FF9A8F' : '#8C1D18', marginTop: 8 },
  }
})
