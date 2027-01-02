import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { ActivityIndicator, Linking, Pressable, Text, TextInput, View } from 'react-native'
import { IftarOffersManager } from '@/src/components/IftarOffersManager'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { publishEid } from '@/src/hooks/useEid'
import { IFTAR_FOR, STAY, useWeekdays } from '@/src/hooks/useRamadanBoards'
import type { EidNow } from '@/src/services/eid'
import { answerItikaf, fetchManagerBoard, saveManagerBoard, type ManagerBoard, type RamadanBoard } from '@/src/services/ramadanBoard'
import { onlyDigits } from '@/src/utils/donation'
import { daysUntil } from '@/src/utils/hijriCalendar'
import { dayOf } from '@/src/utils/ramadanDates'

/** Mosques can fill it in this many days before; people see it from 10 days before. */
const OPENS_BEFORE = 60
const EMPTY: RamadanBoard = {
  fitrah: 0,
  khatamNight: 0,
  iftar: 'none',
  iftarDays: [5],
  iftarFor: 'all',
  iftarNote: '',
  iftarGive: false,
  iftarPeople: 0,
  itikaf: 'none',
  itikafPlaces: 0,
  itikafNote: '',
  itikafLeft: 0,
}

/** From this many days before Ramadan until Eid. */
export const ramadanSoon = (ramadan?: { date: string; eid: string } | null) =>
  Boolean(ramadan) && daysUntil(dayOf(ramadan!.date)) <= OPENS_BEFORE && daysUntil(dayOf(ramadan!.eid)) >= 0

/** Lets a mosque fill in its Ramadan card and answer itikaf requests, inside the box the page gives it. */
export function RamadanBoardManager({ mosqueId, Box }: { mosqueId: string; Box: ComponentType<{ children: ReactNode }> }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t, digits } = useLanguage()
  const weekdays = useWeekdays()
  const [data, setData] = useState<ManagerBoard | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; bad: boolean; at: 'form' | 'requests' | 'offers' } | null>(null)

  useFocusEffect(
    useCallback(() => {
      let alive = true
      fetchManagerBoard(mosqueId)
        .then((result) => alive && setData(result))
        .catch(() => {})
      return () => {
        alive = false
      }
    }, [mosqueId]),
  )

  // Fills the form with what is saved, and again only when that changes, so a new request never wipes typing.
  const savedText = JSON.stringify(data?.board ? { ...data.board, itikafLeft: 0 } : null)
  useEffect(() => {
    const saved = JSON.parse(savedText) as RamadanBoard | null
    if (saved) setForm({ ...saved, iftarDays: saved.iftarDays.length ? saved.iftarDays : EMPTY.iftarDays })
  }, [savedText])

  const ramadan = data?.ramadan
  if (!data || !ramadan || !ramadanSoon(ramadan)) return null

  const set = (change: Partial<RamadanBoard>) => {
    setForm((old) => ({ ...old, ...change }))
    setMessage(null)
  }
  const run = async (at: 'form' | 'requests' | 'offers', work: () => Promise<ManagerBoard & { now: EidNow }>) => {
    setBusy(true)
    setMessage(null)
    try {
      const { now, ...next } = await work()
      setData(next)
      publishEid(now)
      if (at === 'form') setMessage({ text: t('board.saved'), bad: false, at })
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : t('auth.failed'), bad: true, at })
      // Someone may have cancelled, or another admin answered.
      if (at !== 'form') void fetchManagerBoard(mosqueId).then(setData).catch(() => {})
    } finally {
      setBusy(false)
    }
  }
  const note = (at: 'form' | 'requests') =>
    message?.at === at ? <Text style={[styles.message, message.bad && styles.bad]}>{message.text}</Text> : null

  const chips = <T extends string>(options: [T, string][], value: T, pick: (next: T) => void) => (
    <View style={styles.chips} accessibilityRole="radiogroup">
      {options.map(([id, label]) => (
        <Pressable key={id} onPress={() => pick(id)} accessibilityRole="radio" aria-checked={value === id} style={[styles.chip, value === id && styles.chipOn]}>
          <Text style={[styles.chipText, value === id && styles.chipTextOn]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  )
  const number = (field: 'fitrah' | 'khatamNight' | 'itikafPlaces' | 'iftarPeople', label: string, max: number) => (
    <View style={styles.row}>
      <Text style={styles.rowText}>{label}</Text>
      <TextInput
        style={[styles.input, styles.number]}
        value={form[field] ? String(form[field]) : ''}
        onChangeText={(text) => set({ [field]: Number(onlyDigits(text, max)) })}
        keyboardType="number-pad"
        placeholder="–"
        placeholderTextColor={paper.muted}
        accessibilityLabel={label}
      />
    </View>
  )
  const words = (field: 'iftarNote' | 'itikafNote', placeholder: string) => (
    <TextInput
      style={styles.input}
      value={form[field]}
      onChangeText={(text) => set({ [field]: text })}
      placeholder={placeholder}
      placeholderTextColor={paper.muted}
      maxLength={200}
      multiline
    />
  )

  const { requests, board, iftar } = data
  const waiting = requests.filter((row) => row.status === 'waiting').length
  const order = { waiting: 0, accepted: 1, declined: 2 }
  return (
    <>
      {requests.length ? (
        <Box>
          <Text style={styles.title}>{t('itikaf.requests')}</Text>
          <Text style={styles.sub}>
            {[t('itikaf.waitingCount', { count: waiting }), board?.itikaf === 'places' ? t('itikaf.left', { left: board.itikafLeft, places: board.itikafPlaces }) : '']
              .filter(Boolean)
              .join(' · ')}
          </Text>
          {[...requests]
            .sort((a, b) => order[a.status] - order[b.status])
            .map((row) => (
              <View key={row.id} style={styles.request}>
                <View style={styles.between}>
                  <Text style={styles.name}>{row.name}</Text>
                  {row.status !== 'waiting' ? <Text style={styles.state}>{t(row.status === 'accepted' ? 'itikaf.yes' : 'itikaf.no')}</Text> : null}
                </View>
                <Text style={styles.sub}>{[t(STAY[row.stay]), row.note].filter(Boolean).join(' · ')}</Text>
                {row.mobile ? (
                  <Pressable onPress={() => void Linking.openURL(`tel:${row.mobile}`)} accessibilityRole="link" style={styles.call}>
                    <Ionicons name="call-outline" size={15} color={paper.ink} />
                    <Text style={styles.callText}>{row.mobile}</Text>
                  </Pressable>
                ) : null}
                <View style={styles.pair}>
                  {(['accepted', 'declined'] as const)
                    .filter((status) => status !== row.status)
                    .map((status) => (
                      <Pressable
                        key={status}
                        disabled={busy}
                        onPress={() => void run('requests', () => answerItikaf(row.id, status))}
                        accessibilityRole="button"
                        style={[styles.answer, status === 'accepted' && styles.accept, busy && styles.dim]}>
                        <Text style={[styles.answerText, status === 'accepted' && styles.acceptText]}>
                          {t(status === 'accepted' ? 'itikaf.accept' : 'itikaf.decline')}
                        </Text>
                      </Pressable>
                    ))}
                </View>
              </View>
            ))}
          {note('requests')}
        </Box>
      ) : null}

      {iftar && (board?.iftarGive || iftar.offers.length) ? (
        <Box>
          <IftarOffersManager
            mosqueId={mosqueId}
            ramadan={ramadan}
            iftar={iftar}
            busy={busy}
            error={message?.at === 'offers' ? message.text : ''}
            run={(work) => void run('offers', work)}
          />
        </Box>
      ) : null}

      <Box>
        <Text style={styles.title}>{t('board.title')}</Text>
        <Text style={styles.sub}>{t('board.manageHint')}</Text>

        {number('fitrah', t('board.fitrahEach'), 4)}
        {number('khatamNight', t('board.khatamNight'), 2)}

        <Text style={styles.label}>{t('board.iftar')}</Text>
        {chips(
          [
            ['none', t('board.no')],
            ['daily', t('board.everyDay')],
            ['days', t('board.someDays')],
          ],
          form.iftar,
          (iftar) => set({ iftar }),
        )}
        {form.iftar === 'days' ? (
          <View style={styles.chips}>
            {weekdays.map((name, day) => {
              const on = form.iftarDays.includes(day)
              return (
                <Pressable
                  key={day}
                  onPress={() => set({ iftarDays: on ? form.iftarDays.filter((d) => d !== day) : [...form.iftarDays, day].sort() })}
                  accessibilityRole="checkbox"
                  aria-checked={on}
                  style={[styles.chip, styles.day, on && styles.chipOn]}>
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{name}</Text>
                </Pressable>
              )
            })}
          </View>
        ) : null}
        {form.iftar !== 'none' ? (
          <>
            {chips(
              (['all', 'travellers', 'needy'] as const).map((id) => [id, t(IFTAR_FOR[id])]),
              form.iftarFor,
              (iftarFor) => set({ iftarFor }),
            )}
            {words('iftarNote', t('board.iftarNotePh'))}
            <Text style={styles.label}>{t('give.allow')}</Text>
            <Text style={styles.sub}>{t('give.allowHint')}</Text>
            {chips(
              [
                ['no', t('board.no')],
                ['yes', t('give.yes')],
              ],
              form.iftarGive ? 'yes' : 'no',
              (value) => set({ iftarGive: value === 'yes' }),
            )}
            {form.iftarGive ? number('iftarPeople', t('give.howMany'), 4) : null}
          </>
        ) : null}

        <Text style={styles.label}>{t('itikaf.title')}</Text>
        {chips(
          [
            ['none', t('board.notShown')],
            ['ask', t('itikaf.askMosque')],
            ['places', t('itikaf.inApp')],
          ],
          form.itikaf,
          (itikaf) => set({ itikaf }),
        )}
        {form.itikaf === 'places' ? number('itikafPlaces', t('itikaf.places'), 3) : null}
        {form.itikaf !== 'none' ? words('itikafNote', t('itikaf.adminNotePh')) : null}

        <Pressable
          style={[styles.save, busy && styles.dim]}
          disabled={busy}
          onPress={() => void run('form', () => saveManagerBoard(mosqueId, ramadan.key, form))}
          accessibilityRole="button">
          {busy ? <ActivityIndicator color={paper.onInk} /> : <Text style={styles.saveText}>{t('board.save')}</Text>}
        </Pressable>
        {note('form')}
        {daysUntil(dayOf(ramadan.date)) > 10 ? <Text style={styles.sub}>{t('board.shownFrom', { days: digits(10) })}</Text> : null}
      </Box>
    </>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 21, lineHeight: 25, color: paper.ink, letterSpacing: -0.3 },
    sub: { ...med, fontSize: 12.5, lineHeight: 17, color: paper.muted, marginTop: 3 },
    label: { ...bold, fontSize: 14.5, color: paper.ink, marginTop: 14 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
    rowText: { ...med, flex: 1, fontSize: 14.5, color: paper.ink },
    number: { width: 84, marginTop: 0, textAlign: 'center' },
    input: { ...med, fontSize: 14, color: paper.ink, backgroundColor: paper.chip, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, marginTop: 10 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
    chip: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, backgroundColor: paper.chip },
    day: { paddingHorizontal: 11 },
    chipOn: { backgroundColor: paper.ink },
    chipText: { ...bold, fontSize: 13, color: paper.ink },
    chipTextOn: { color: paper.onInk },
    save: { alignItems: 'center', justifyContent: 'center', minHeight: 46, borderRadius: 23, backgroundColor: paper.ink, marginTop: 16 },
    saveText: { ...bold, fontSize: 15, color: paper.onInk },
    dim: { opacity: 0.6 },
    message: { ...med, fontSize: 13, lineHeight: 18, color: paper.ink, marginTop: 8 },
    bad: { color: mode === 'dark' ? '#FF9A8F' : '#8C1D18' },
    request: { borderTopWidth: 1, borderTopColor: paper.line, marginTop: 12, paddingTop: 12 },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    name: { ...bold, flexShrink: 1, fontSize: 15, color: paper.ink },
    state: { ...bold, fontSize: 12.5, color: paper.muted },
    call: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 36 },
    callText: { ...bold, fontSize: 13.5, color: paper.ink },
    pair: { flexDirection: 'row', gap: 8, marginTop: 4 },
    answer: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: paper.chip },
    accept: { backgroundColor: '#1B5E52' },
    answerText: { ...bold, fontSize: 14, color: paper.ink },
    acceptText: { color: '#FFFFFF' },
  }
})
