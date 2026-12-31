import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { ActivityIndicator, Linking, Pressable, Text, TextInput, View } from 'react-native'
import { DayPicker, useNikahWhen, WhenFields } from '@/src/components/NikahWhen'
import { useSaveAfterTyping } from '@/src/components/PrayerTimeFields'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import {
  answerNikah,
  fetchManagerNikah,
  saveNikahSettings,
  type ManagerNikah,
  type NikahAnswer,
  type NikahRequest,
  type NikahSettings,
  type NikahWhen,
} from '@/src/services/nikah'
import { confirmAction } from '@/src/utils/confirm'
import { onlyDigits } from '@/src/utils/donation'

const EMPTY: NikahSettings = { on: false, hasImam: true, perDay: 1, fee: 0, needs: '', closed: [] }
const ORDER = { waiting: 0, offered: 1, confirmed: 2, declined: 3 }
const STATE = { offered: 'nikah.stateOffered', confirmed: 'nikah.stateConfirmed', declined: 'nikah.stateDeclined' } as const

/** Lets a mosque turn on Nikah requests, close days and answer families, inside the box the page gives it. */
export function NikahManager({ mosqueId, Box }: { mosqueId: string; Box: ComponentType<{ children: ReactNode }> }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t, digits } = useLanguage()
  const whenText = useNikahWhen()
  const [data, setData] = useState<ManagerNikah | null>(null)
  const [form, setForm] = useState(EMPTY)
  /** The request another time is being suggested for. */
  const [offer, setOffer] = useState<{ id: string; when: NikahWhen } | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; bad: boolean; at: 'form' | 'requests' } | null>(null)

  useFocusEffect(
    useCallback(() => {
      let alive = true
      fetchManagerNikah(mosqueId)
        .then((result) => alive && setData(result))
        .catch(() => {})
      return () => {
        alive = false
      }
    }, [mosqueId]),
  )

  // Fills the form with what is saved, and again only when that changes, so a new request never wipes typing.
  const savedText = JSON.stringify(data?.settings ?? null)
  useEffect(() => {
    const saved = JSON.parse(savedText) as NikahSettings | null
    if (saved) setForm(saved)
  }, [savedText])

  const run = async (at: 'form' | 'requests', work: () => Promise<ManagerNikah>) => {
    setBusy(true)
    setMessage(null)
    try {
      setData(await work())
      if (at === 'requests') setOffer(null)
      else setMessage({ text: t('board.saved'), bad: false, at })
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : t('auth.failed'), bad: true, at })
      // The family may have cancelled, or another admin answered.
      void fetchManagerNikah(mosqueId).then(setData).catch(() => {})
    } finally {
      setBusy(false)
    }
  }
  const answer = (id: string, body: NikahAnswer) => run('requests', () => answerNikah(id, body))
  // A time still being typed counts too.
  const sendOffer = useSaveAfterTyping(() => {
    if (!offer) return
    if (!offer.when.day) return setMessage({ text: t('nikah.needDay'), bad: true, at: 'requests' })
    void answer(offer.id, { status: 'offered', ...offer.when })
  })

  if (!data) return null

  const set = (change: Partial<NikahSettings>) => {
    setForm((old) => ({ ...old, ...change }))
    setMessage(null)
  }
  const decline = async (row: NikahRequest) => {
    const sure =
      row.status !== 'confirmed' || (await confirmAction(t('nikah.callOff'), t('nikah.callOffAsk'), t('nikah.callOff'), t('admin.cancel')))
    if (sure) await answer(row.id, { status: 'declined' })
  }
  const note = (at: 'form' | 'requests') =>
    message?.at === at ? <Text style={[styles.message, message.bad && styles.bad]}>{message.text}</Text> : null

  const pick = <T,>(options: [T, string][], value: T, choose: (next: T) => void) => (
    <View style={styles.chips} accessibilityRole="radiogroup">
      {options.map(([id, label]) => (
        <Pressable key={String(id)} onPress={() => choose(id)} accessibilityRole="radio" aria-checked={value === id} style={[styles.chip, value === id && styles.chipOn]}>
          <Text style={[styles.chipText, value === id && styles.chipTextOn]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  )
  const number = (field: 'perDay' | 'fee', label: string, max: number) => (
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

  const closed = data.settings?.closed ?? []
  const waiting = data.requests.filter((row) => row.status === 'waiting').length
  return (
    <>
      {data.requests.length ? (
        <Box>
          <Text style={styles.title}>{t('nikah.requests')}</Text>
          <Text style={styles.sub}>{t('itikaf.waitingCount', { count: waiting })}</Text>
          {[...data.requests]
            .sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.day.localeCompare(b.day))
            .map((row) => (
              <View key={row.id} style={styles.request}>
                <View style={styles.between}>
                  <Text style={styles.name}>{whenText(row.offer ?? row)}</Text>
                  {row.status !== 'waiting' ? <Text style={styles.state}>{t(STATE[row.status])}</Text> : null}
                </View>
                <Text style={styles.sub}>
                  {[row.name, t(row.needsImam ? 'nikah.theirImam' : 'nikah.ownImam'), row.guests ? t('nikah.guests', { count: digits(row.guests) }) : '', row.note]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
                {row.mobile ? (
                  <Pressable onPress={() => void Linking.openURL(`tel:${row.mobile}`)} accessibilityRole="link" style={styles.call}>
                    <Ionicons name="call-outline" size={15} color={paper.ink} />
                    <Text style={styles.callText}>{row.mobile}</Text>
                  </Pressable>
                ) : null}

                {offer?.id === row.id ? (
                  <>
                    <WhenFields value={offer.when} busy={[...closed, ...data.full]} onChange={(when) => setOffer({ id: row.id, when })} />
                    <Pressable style={[styles.save, busy && styles.dim]} disabled={busy} onPress={sendOffer} accessibilityRole="button">
                      {busy ? <ActivityIndicator color={paper.onInk} /> : <Text style={styles.saveText}>{t('nikah.sendTime')}</Text>}
                    </Pressable>
                    <Pressable onPress={() => setOffer(null)} disabled={busy} accessibilityRole="button" style={styles.plain}>
                      <Text style={styles.answerText}>{t('admin.cancel')}</Text>
                    </Pressable>
                  </>
                ) : row.status !== 'declined' ? (
                  <View style={styles.chips}>
                    {row.status === 'waiting' ? (
                      <Pressable
                        disabled={busy}
                        onPress={() => void answer(row.id, { status: 'confirmed' })}
                        accessibilityRole="button"
                        style={[styles.answer, styles.accept, busy && styles.dim]}>
                        <Text style={[styles.answerText, styles.acceptText]}>{t('nikah.confirm')}</Text>
                      </Pressable>
                    ) : null}
                    {row.status !== 'confirmed' ? (
                      <Pressable
                        disabled={busy}
                        onPress={() => {
                          const { day, afterPrayer, startTime } = row.offer ?? row
                          setOffer({ id: row.id, when: { day, afterPrayer, startTime: startTime || '11:00 AM' } })
                          setMessage(null)
                        }}
                        accessibilityRole="button"
                        style={[styles.answer, busy && styles.dim]}>
                        <Text style={styles.answerText}>{t('nikah.suggest')}</Text>
                      </Pressable>
                    ) : null}
                    <Pressable disabled={busy} onPress={() => void decline(row)} accessibilityRole="button" style={[styles.answer, busy && styles.dim]}>
                      <Text style={styles.answerText}>{t(row.status === 'confirmed' ? 'nikah.callOff' : 'itikaf.decline')}</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            ))}
          {note('requests')}
        </Box>
      ) : null}

      <Box>
        <Text style={styles.title}>{t('nikah.title')}</Text>
        <Text style={styles.sub}>{t('nikah.manageHint')}</Text>
        {pick(
          [
            [false, t('nikah.off')],
            [true, t('nikah.on')],
          ],
          form.on,
          (on) => set({ on }),
        )}
        {form.on ? (
          <>
            <Text style={styles.label}>{t('mosque.imam')}</Text>
            {pick(
              [
                [true, t('nikah.imamYes')],
                [false, t('nikah.imamNo')],
              ],
              form.hasImam,
              (hasImam) => set({ hasImam }),
            )}
            {number('perDay', t('nikah.perDay'), 2)}
            {number('fee', t('nikah.fee'), 6)}
            <Text style={styles.label}>{t('nikah.asksFor')}</Text>
            <TextInput
              style={[styles.input, styles.list]}
              value={form.needs}
              onChangeText={(needs) => set({ needs })}
              placeholder={t('nikah.needsPh')}
              placeholderTextColor={paper.muted}
              maxLength={500}
              multiline
            />
            <Text style={styles.label}>{t('nikah.closedDays')}</Text>
            <Text style={styles.sub}>{t('nikah.closedHint')}</Text>
            <DayPicker
              value=""
              off={form.closed}
              taken={data.full.filter((day) => !form.closed.includes(day))}
              offTaps
              onPick={(day) => set({ closed: form.closed.includes(day) ? form.closed.filter((d) => d !== day) : [...form.closed, day].sort() })}
            />
          </>
        ) : null}
        {form.on || data.settings ? (
          <Pressable
            style={[styles.save, busy && styles.dim]}
            disabled={busy}
            onPress={() => void run('form', () => saveNikahSettings(mosqueId, form))}
            accessibilityRole="button">
            {busy ? <ActivityIndicator color={paper.onInk} /> : <Text style={styles.saveText}>{t('nikah.save')}</Text>}
          </Pressable>
        ) : null}
        {note('form')}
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
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
    rowText: { ...med, flex: 1, fontSize: 14.5, color: paper.ink },
    number: { width: 92, marginTop: 0, textAlign: 'center' },
    input: { ...med, fontSize: 14, color: paper.ink, backgroundColor: paper.chip, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, marginTop: 10 },
    list: { minHeight: 96, textAlignVertical: 'top' },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
    chip: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, backgroundColor: paper.chip },
    chipOn: { backgroundColor: paper.ink },
    chipText: { ...bold, fontSize: 13, color: paper.ink },
    chipTextOn: { color: paper.onInk },
    save: { alignItems: 'center', justifyContent: 'center', minHeight: 46, borderRadius: 23, backgroundColor: paper.ink, marginTop: 14 },
    saveText: { ...bold, fontSize: 15, color: paper.onInk },
    plain: { alignItems: 'center', justifyContent: 'center', minHeight: 42 },
    dim: { opacity: 0.6 },
    message: { ...med, fontSize: 13, lineHeight: 18, color: paper.ink, marginTop: 8 },
    bad: { color: mode === 'dark' ? '#FF9A8F' : '#8C1D18' },
    request: { borderTopWidth: 1, borderTopColor: paper.line, marginTop: 12, paddingTop: 12 },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    name: { ...bold, flexShrink: 1, fontSize: 15, lineHeight: 21, color: paper.ink },
    state: { ...bold, fontSize: 12.5, color: paper.muted },
    call: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 36 },
    callText: { ...bold, fontSize: 13.5, color: paper.ink },
    answer: { flexGrow: 1, minHeight: 42, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: paper.chip },
    accept: { backgroundColor: '#1B5E52' },
    answerText: { ...bold, fontSize: 14, color: paper.ink },
    acceptText: { color: '#FFFFFF' },
  }
})
