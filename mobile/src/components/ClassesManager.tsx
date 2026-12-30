import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from 'expo-router'
import { useCallback, useState, type ComponentType, type ReactNode } from 'react'
import { ActivityIndicator, Linking, Pressable, Text, TextInput, View } from 'react-native'
import { CompactTime, useSaveAfterTyping } from '@/src/components/PrayerTimeFields'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { refreshClasses, useClassText } from '@/src/hooks/useClasses'
import { useWeekdays } from '@/src/hooks/useRamadanBoards'
import {
  answerClassRequest,
  CLASS_AUDIENCES,
  CLASS_KINDS,
  CLASS_PRAYERS,
  confirmClasses,
  fetchManagerClasses,
  removeClass,
  saveClass,
  setClassFull,
  type ClassForm,
  type ManagerClasses,
  type MosqueClass,
} from '@/src/services/classes'
import { confirmAction } from '@/src/utils/confirm'
import { onlyDigits } from '@/src/utils/donation'

const EMPTY: ClassForm = { kind: 'nazra', audience: 'children', ageFrom: 0, ageTo: 0, days: [1, 2, 3, 4, 5], afterPrayer: 'asr', startTime: '5:00 PM', fee: 0, note: '' }
const ORDER = { waiting: 0, accepted: 1, declined: 2 }

/** Lets a mosque add its classes and answer people who ask for a place, inside the box the page gives it. */
export function ClassesManager({ mosqueId, Box }: { mosqueId: string; Box: ComponentType<{ children: ReactNode }> }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t, digits, prayerName } = useLanguage()
  const classText = useClassText()
  const weekdays = useWeekdays()
  const [data, setData] = useState<ManagerClasses | null>(null)
  /** Which class the form is open for; null for a new one. */
  const [editing, setEditing] = useState<{ id: string | null } | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; bad: boolean; at: 'classes' | 'requests' } | null>(null)

  useFocusEffect(
    useCallback(() => {
      let alive = true
      fetchManagerClasses(mosqueId)
        .then((result) => alive && setData(result))
        .catch(() => {})
      return () => {
        alive = false
      }
    }, [mosqueId]),
  )

  const run = async (at: 'classes' | 'requests', work: () => Promise<ManagerClasses>, done = '') => {
    setBusy(true)
    setMessage(null)
    try {
      setData(await work())
      if (at === 'classes') setEditing(null)
      if (done) setMessage({ text: done, bad: false, at })
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : t('auth.failed'), bad: true, at })
      // Someone may have cancelled, or another admin changed it.
      void fetchManagerClasses(mosqueId).then(setData).catch(() => {})
    } finally {
      setBusy(false)
      void refreshClasses()
    }
  }
  // A time still being typed counts too.
  const save = useSaveAfterTyping(() => void run('classes', () => saveClass(mosqueId, editing?.id ?? null, form), t('board.saved')))

  if (!data) return null

  const set = (change: Partial<ClassForm>) => {
    setForm((old) => ({ ...old, ...change }))
    setMessage(null)
  }
  const openForm = (item: MosqueClass | null) => {
    setForm(item ? { ...item, startTime: item.startTime || EMPTY.startTime } : EMPTY)
    setEditing({ id: item?.id ?? null })
    setMessage(null)
  }
  const remove = async (item: MosqueClass) => {
    if (await confirmAction(t('class.remove'), t('class.removeAsk'), t('class.remove'), t('admin.cancel'))) {
      await run('classes', () => removeClass(item.id))
    }
  }
  const note = (at: 'classes' | 'requests') =>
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
  const number = (field: 'ageFrom' | 'ageTo' | 'fee', label: string, max: number, empty = '–') => (
    <View style={styles.row}>
      <Text style={styles.rowText}>{label}</Text>
      <TextInput
        style={[styles.input, styles.number]}
        value={form[field] ? String(form[field]) : ''}
        onChangeText={(text) => set({ [field]: Number(onlyDigits(text, max)) })}
        keyboardType="number-pad"
        placeholder={empty}
        placeholderTextColor={paper.muted}
        accessibilityLabel={label}
      />
    </View>
  )

  const { requests, classes } = data
  const children = form.audience === 'children' || form.audience === 'boys' || form.audience === 'girls'
  const waiting = requests.filter((row) => row.status === 'waiting').length
  return (
    <>
      {requests.length ? (
        <Box>
          <Text style={styles.title}>{t('class.requests')}</Text>
          <Text style={styles.sub}>{t('itikaf.waitingCount', { count: waiting })}</Text>
          {[...requests]
            .sort((a, b) => ORDER[a.status] - ORDER[b.status])
            .map((row) => {
              const item = classes.find((c) => c.id === row.classId)
              return (
                <View key={row.id} style={styles.request}>
                  <View style={styles.between}>
                    <Text style={styles.name}>
                      {`${t(`class.kind.${row.kind}`)} · ${row.age ? t('class.childAge', { age: digits(row.age) }) : row.name}`}
                    </Text>
                    {row.status !== 'waiting' ? <Text style={styles.state}>{t(row.status === 'accepted' ? 'class.given' : 'class.full')}</Text> : null}
                  </View>
                  {item ? <Text style={styles.sub}>{classText(item).when}</Text> : null}
                  <Text style={styles.sub}>{[row.age ? t('class.askedBy', { name: row.name }) : '', row.note].filter(Boolean).join(' · ')}</Text>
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
                          onPress={() => void run('requests', () => answerClassRequest(row.id, status))}
                          accessibilityRole="button"
                          style={[styles.answer, status === 'accepted' && styles.accept, busy && styles.dim]}>
                          <Text style={[styles.answerText, status === 'accepted' && styles.acceptText]}>
                            {t(status === 'accepted' ? 'class.give' : 'class.isFull')}
                          </Text>
                        </Pressable>
                      ))}
                  </View>
                </View>
              )
            })}
          <Text style={[styles.sub, styles.foot]}>{t('class.fullHint')}</Text>
          {note('requests')}
        </Box>
      ) : null}

      <Box>
        <Text style={styles.title}>{t('class.manage')}</Text>
        <Text style={styles.sub}>{t('class.manageHint')}</Text>

        {data.askRunning ? (
          <View style={styles.question}>
            <Text style={styles.name}>{t('class.runningAsk')}</Text>
            <Text style={styles.sub}>{t(data.hidden ? 'class.runningHidden' : 'class.runningHint')}</Text>
            <Pressable
              disabled={busy}
              onPress={() => void run('classes', () => confirmClasses(mosqueId), t('board.saved'))}
              accessibilityRole="button"
              style={[styles.save, busy && styles.dim]}>
              <Text style={styles.saveText}>{t('class.runningYes')}</Text>
            </Pressable>
          </View>
        ) : null}

        {classes.map((item) => {
          const { who, when, fee } = classText(item)
          return (
            <View key={item.id} style={styles.request}>
              <View style={styles.between}>
                <Text style={styles.name}>{t(`class.kind.${item.kind}`)}</Text>
                <Text style={styles.state}>{t(item.full ? 'class.full' : 'class.open')}</Text>
              </View>
              <Text style={styles.sub}>{who}</Text>
              <Text style={styles.sub}>{`${when} · ${fee}`}</Text>
              <View style={styles.chips}>
                <Pressable disabled={busy} onPress={() => openForm(item)} accessibilityRole="button" style={styles.chip}>
                  <Text style={styles.chipText}>{t('class.edit')}</Text>
                </Pressable>
                <Pressable
                  disabled={busy}
                  onPress={() => void run('classes', () => setClassFull(item.id, !item.full))}
                  accessibilityRole="button"
                  style={[styles.chip, busy && styles.dim]}>
                  <Text style={styles.chipText}>{t(item.full ? 'class.reopen' : 'class.markFull')}</Text>
                </Pressable>
                <Pressable disabled={busy} onPress={() => void remove(item)} accessibilityRole="button" style={styles.chip}>
                  <Text style={styles.chipText}>{t('class.remove')}</Text>
                </Pressable>
              </View>
            </View>
          )
        })}

        {editing ? (
          <View style={styles.request}>
            <Text style={styles.name}>{t(editing.id ? 'class.edit' : 'class.add')}</Text>
            {chips(CLASS_KINDS.map((id) => [id, t(`class.kind.${id}`)]), form.kind, (kind) => set({ kind }))}

            <Text style={styles.label}>{t('class.who')}</Text>
            {chips(CLASS_AUDIENCES.map((id) => [id, t(`class.for.${id}`)]), form.audience, (audience) => set({ audience }))}
            {children ? (
              <>
                {number('ageFrom', t('class.youngest'), 2)}
                {number('ageTo', t('class.oldest'), 2)}
              </>
            ) : null}

            <Text style={styles.label}>{t('class.days')}</Text>
            <View style={styles.chips}>
              {weekdays.map((name, day) => {
                const on = form.days.includes(day)
                return (
                  <Pressable
                    key={day}
                    onPress={() => set({ days: on ? form.days.filter((d) => d !== day) : [...form.days, day].sort() })}
                    accessibilityRole="checkbox"
                    aria-checked={on}
                    style={[styles.chip, styles.day, on && styles.chipOn]}>
                    <Text style={[styles.chipText, on && styles.chipTextOn]}>{name}</Text>
                  </Pressable>
                )
              })}
            </View>

            <Text style={styles.label}>{t('class.time')}</Text>
            {chips(
              [...CLASS_PRAYERS.map((id): [ClassForm['afterPrayer'], string] => [id, t('class.after', { prayer: prayerName(id) })]), ['', t('class.otherTime')]],
              form.afterPrayer,
              (afterPrayer) => set({ afterPrayer }),
            )}
            {form.afterPrayer === '' ? (
              <View style={styles.row}>
                <Text style={styles.rowText}>{t('class.startsAt')}</Text>
                <CompactTime required periodHint="PM" label={t('class.startsAt')} value={form.startTime} onChange={(startTime) => set({ startTime })} />
              </View>
            ) : null}

            {number('fee', t('class.feeMonth'), 5, t('class.free'))}
            <TextInput
              style={styles.input}
              value={form.note}
              onChangeText={(text) => set({ note: text })}
              placeholder={t('class.adminNotePh')}
              placeholderTextColor={paper.muted}
              maxLength={200}
              multiline
            />
            <Pressable style={[styles.save, busy && styles.dim]} disabled={busy} onPress={save} accessibilityRole="button">
              {busy ? <ActivityIndicator color={paper.onInk} /> : <Text style={styles.saveText}>{t('class.save')}</Text>}
            </Pressable>
            <Pressable onPress={() => setEditing(null)} disabled={busy} accessibilityRole="button" style={styles.plain}>
              <Text style={styles.answerText}>{t('admin.cancel')}</Text>
            </Pressable>
          </View>
        ) : (
          <Pressable onPress={() => openForm(null)} accessibilityRole="button" style={styles.add}>
            <Ionicons name="add" size={17} color={paper.ink} />
            <Text style={styles.answerText}>{t('class.add')}</Text>
          </Pressable>
        )}
        {note('classes')}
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
    foot: { marginTop: 12 },
    label: { ...bold, fontSize: 14.5, color: paper.ink, marginTop: 14 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
    rowText: { ...med, flex: 1, fontSize: 14.5, color: paper.ink },
    number: { width: 84, marginTop: 0, textAlign: 'center' },
    input: { ...med, fontSize: 14, color: paper.ink, backgroundColor: paper.chip, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, marginTop: 10 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
    chip: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, backgroundColor: paper.chip },
    day: { paddingHorizontal: 11 },
    chipOn: { backgroundColor: paper.ink },
    chipText: { ...bold, fontSize: 13, color: paper.ink },
    chipTextOn: { color: paper.onInk },
    save: { alignItems: 'center', justifyContent: 'center', minHeight: 46, borderRadius: 23, backgroundColor: paper.ink, marginTop: 14 },
    saveText: { ...bold, fontSize: 15, color: paper.onInk },
    add: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, borderRadius: 999, backgroundColor: paper.chip, marginTop: 14 },
    plain: { alignItems: 'center', justifyContent: 'center', minHeight: 42 },
    dim: { opacity: 0.6 },
    message: { ...med, fontSize: 13, lineHeight: 18, color: paper.ink, marginTop: 8 },
    bad: { color: mode === 'dark' ? '#FF9A8F' : '#8C1D18' },
    question: { borderRadius: 16, borderWidth: 1, borderColor: paper.line, padding: 14, marginTop: 12 },
    request: { borderTopWidth: 1, borderTopColor: paper.line, marginTop: 12, paddingTop: 12 },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    name: { ...bold, flexShrink: 1, fontSize: 15, lineHeight: 21, color: paper.ink },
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
