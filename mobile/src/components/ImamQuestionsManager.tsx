import { useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, Switch, Text, TextInput, View } from 'react-native'
import { PrivateVoicePlayer } from '@/src/components/VoiceNotePlayer'
import { VoiceRecorder } from '@/src/components/VoiceRecorder'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { answerImamQuestion, declineImamQuestion, fetchImamPage, saveImamSettings, shareImamAnswer, type ImamPage, type ImamQuestion, type ImamSettings } from '@/src/services/imamQuestions'
import { recordingToBase64 } from '@/src/services/islamicChat'
import { confirmAction } from '@/src/utils/confirm'

const WEEKS = [5, 10, 20, 50]
const ANSWERED_SHOWN = 5

type Draft = { id: string; text: string; voice: string | null; seeMe: boolean; isPublic: boolean; publicQuestion: string }

/** Where an imam reads and answers questions. The server opens it only to people with the imam role. */
export function ImamQuestionsManager({ mosqueId, Box }: { mosqueId: string; Box: ComponentType<{ children: ReactNode }> }) {
  const styles = useStyles()
  const paper = paperColors(useTheme().mode)
  const { t, digits } = useLanguage()
  const [data, setData] = useState<ImamPage | null>(null)
  const [form, setForm] = useState<ImamSettings>({ on: false, perWeek: 10, note: '' })
  const [draft, setDraft] = useState<Draft | null>(null)
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const [recording, setRecording] = useState(false)
  const [message, setMessage] = useState<{ text: string; bad: boolean; at: 'form' | 'questions' } | null>(null)

  useFocusEffect(
    useCallback(() => {
      let alive = true
      fetchImamPage(mosqueId)
        .then((page) => alive && setData(page))
        .catch((e) => alive && setMessage({ text: e instanceof Error ? e.message : '', bad: true, at: 'questions' }))
      return () => {
        alive = false
      }
    }, [mosqueId]),
  )

  // Again only when the saved ones change, so a new question never wipes typing.
  const savedText = JSON.stringify(data?.settings ?? null)
  useEffect(() => {
    const saved = JSON.parse(savedText) as ImamSettings | null
    if (saved) setForm(saved)
  }, [savedText])

  const run = async (at: 'form' | 'questions', work: () => Promise<ImamPage>, done: string) => {
    setBusy(true)
    setMessage(null)
    try {
      setData(await work())
      if (at === 'questions') setDraft(null)
      setMessage({ text: done, bad: false, at })
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : t('auth.failed'), bad: true, at })
      // The person may have deleted it since.
      if (at === 'questions') void fetchImamPage(mosqueId).then(setData).catch(() => {})
    } finally {
      setBusy(false)
    }
  }
  const note = (at: 'form' | 'questions') =>
    message?.at === at ? (
      <Text style={[styles.message, message.bad && styles.bad]} accessibilityLiveRegion="polite">
        {message.text}
      </Text>
    ) : null

  const startAnswer = (row: ImamQuestion) => {
    setMessage(null)
    setDraft({ id: row.id, text: row.answer, voice: row.audioPath, seeMe: row.seeMe, isPublic: row.isPublic, publicQuestion: row.publicQuestion || row.question })
  }
  const set = (change: Partial<Draft>) => {
    setDraft((old) => (old ? { ...old, ...change } : old))
    setMessage(null)
  }
  const send = (row: ImamQuestion, now: Draft) => {
    if (!now.text.trim() && !now.voice && !now.seeMe) return setMessage({ text: t('imam.needAnswer'), bad: true, at: 'questions' })
    void run(
      'questions',
      async () => {
        const kept = now.voice !== null && now.voice === row.audioPath
        const voice = now.voice && !kept ? await recordingToBase64(now.voice) : null
        return answerImamQuestion(row.id, {
          answer: now.text.trim(),
          ...(voice ? { audioBase64: voice.audioBase64, mime: voice.mime } : {}),
          keepAudio: kept,
          seeMe: now.seeMe,
          isPublic: now.isPublic,
          publicQuestion: now.publicQuestion.trim(),
        })
      },
      t('imam.sent'),
    )
  }
  const decline = async (row: ImamQuestion) => {
    if (await confirmAction(t('itikaf.decline'), t('imam.declineAsk'), t('itikaf.decline'), t('admin.cancel'))) await run('questions', () => declineImamQuestion(row.id), t('itikaf.no'))
  }

  const toggle = (label: string, sub: string, on: boolean, onChange: (value: boolean) => void) => (
    <View style={styles.toggle}>
      <View style={styles.grow}>
        <Text style={styles.strong}>{label}</Text>
        {sub ? <Text style={styles.sub}>{sub}</Text> : null}
      </View>
      <Switch value={on} onValueChange={onChange} accessibilityLabel={label} trackColor={{ true: '#1B5E52', false: paper.faint }} thumbColor="#FFFFFF" />
    </View>
  )
  const button = (label: string, onPress: () => void, main = false) => (
    <Pressable onPress={onPress} disabled={busy || recording} accessibilityRole="button" style={[styles.button, main && styles.main, (busy || recording) && styles.dim]}>
      <Text style={[styles.buttonText, main && styles.mainText]}>{label}</Text>
    </Pressable>
  )

  const questionRow = (row: ImamQuestion) => {
    const now = draft?.id === row.id ? draft : null
    return (
      <View key={row.id} style={styles.row}>
        <Text style={styles.question}>{row.question}</Text>
        <Text style={styles.sub}>{[row.name || t('imam.noName'), t(row.mayShare ? 'imam.mayShare' : 'imam.keepPrivate')].join(' · ')}</Text>
        {now ? (
          <>
            <VoiceRecorder uri={now.voice} onChange={(voice) => set({ voice })} onBusy={setRecording} />
            <TextInput
              style={[styles.input, styles.tall]}
              value={now.text}
              onChangeText={(text) => set({ text })}
              placeholder={t('imam.writePh')}
              placeholderTextColor={paper.muted}
              maxLength={1500}
              multiline
              textAlignVertical="top"
            />
            {toggle(t('imam.seeMe'), t('imam.seeMeText'), now.seeMe, (seeMe) => set({ seeMe }))}
            {row.mayShare ? toggle(t('imam.showOn'), t('imam.showOnSub'), now.isPublic, (isPublic) => set({ isPublic })) : null}
            {now.isPublic ? (
              <TextInput
                style={styles.input}
                value={now.publicQuestion}
                onChangeText={(publicQuestion) => set({ publicQuestion })}
                accessibilityLabel={t('imam.showOnSub')}
                maxLength={600}
                multiline
              />
            ) : null}
            <View style={styles.pair}>
              {button(t('imam.sendAnswer'), () => send(row, now), true)}
              {button(t('admin.cancel'), () => setDraft(null))}
            </View>
            {busy ? <ActivityIndicator color={paper.ink} style={styles.spin} /> : null}
            {note('questions')}
          </>
        ) : (
          <>
            {row.audioPath ? <PrivateVoicePlayer key={row.audioPath} source={row.audioPath} /> : null}
            {row.answer ? <Text style={styles.answer}>{row.answer}</Text> : null}
            {row.seeMe ? <Text style={styles.answer}>{t('imam.seeMeText')}</Text> : null}
            {row.isPublic ? <Text style={styles.sub}>{t('imam.onPage')}</Text> : null}
            <View style={styles.pair}>
              {button(t(row.status === 'waiting' ? 'imam.answerIt' : 'imam.change'), () => startAnswer(row), row.status === 'waiting')}
              {row.status === 'waiting'
                ? button(t('itikaf.decline'), () => void decline(row))
                : row.isPublic
                  ? button(t('imam.hide'), () => void run('questions', () => shareImamAnswer(row.id, false, ''), t('imam.hidden')))
                  : null}
            </View>
          </>
        )}
      </View>
    )
  }

  if (!data) return message ? <Box>{note('questions')}</Box> : null
  const waiting = data.questions.filter((row) => row.status === 'waiting').reverse()
  const answered = data.questions.filter((row) => row.status === 'answered')
  return (
    <>
      <Box>
        <Text style={styles.title}>{t('imam.questions')}</Text>
        <Text style={styles.sub}>{t('imam.onlyYou')}</Text>
        {waiting.length ? waiting.map(questionRow) : <Text style={styles.answer}>{t(data.settings.on ? 'imam.none' : 'imam.turnOnFirst')}</Text>}
        {draft ? null : note('questions')}
      </Box>

      <Box>
        {toggle(t('imam.take'), t('imam.takeSub'), form.on, (on) => {
          setForm((old) => ({ ...old, on }))
          setMessage(null)
        })}
        {form.on ? (
          <>
            <Text style={styles.strong}>{t('imam.perWeek')}</Text>
            <View style={styles.chips} accessibilityRole="radiogroup">
              {WEEKS.map((count) => (
                <Pressable
                  key={count}
                  onPress={() => setForm((old) => ({ ...old, perWeek: count }))}
                  accessibilityRole="radio"
                  aria-checked={form.perWeek === count}
                  style={[styles.chip, form.perWeek === count && styles.chipOn]}>
                  <Text style={[styles.buttonText, form.perWeek === count && styles.mainText]}>{digits(count)}</Text>
                </Pressable>
              ))}
            </View>
            <TextInput
              style={styles.input}
              value={form.note}
              onChangeText={(text) => setForm((old) => ({ ...old, note: text }))}
              placeholder={t('imam.notePh')}
              placeholderTextColor={paper.muted}
              maxLength={200}
              multiline
            />
          </>
        ) : null}
        <View style={styles.pair}>{button(t('five.save'), () => void run('form', () => saveImamSettings(mosqueId, { ...form, note: form.note.trim() }), t('board.saved')), true)}</View>
        {note('form')}
      </Box>

      {answered.length ? (
        <Box>
          <Text style={styles.title}>{t('imam.answered')}</Text>
          {(all ? answered : answered.slice(0, ANSWERED_SHOWN)).map(questionRow)}
          {answered.length > ANSWERED_SHOWN && !all ? <View style={styles.pair}>{button(t('ramadan.showAll', { count: digits(answered.length) }), () => setAll(true))}</View> : null}
        </Box>
      ) : null}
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
    strong: { ...bold, fontSize: 14.5, lineHeight: 20, color: paper.ink },
    row: { borderTopWidth: 1, borderTopColor: paper.line, marginTop: 14, paddingTop: 12 },
    question: { ...bold, fontSize: 15, lineHeight: 21, color: paper.ink },
    answer: { ...med, fontSize: 14, lineHeight: 20, color: paper.ink, marginTop: 8 },
    toggle: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, marginVertical: 6 },
    grow: { flex: 1, minWidth: 0 },
    input: { ...med, fontSize: 14, lineHeight: 20, color: paper.ink, backgroundColor: paper.chip, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, marginTop: 10 },
    tall: { minHeight: 90 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
    chip: { minWidth: 52, minHeight: 42, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, backgroundColor: paper.chip },
    chipOn: { backgroundColor: paper.ink },
    pair: { flexDirection: 'row', gap: 8, marginTop: 12 },
    button: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 999, paddingHorizontal: 10, backgroundColor: paper.chip },
    buttonText: { ...bold, fontSize: 14, color: paper.ink, textAlign: 'center' },
    main: { backgroundColor: paper.ink },
    mainText: { color: paper.onInk },
    dim: { opacity: 0.6 },
    spin: { marginTop: 8 },
    message: { ...med, fontSize: 13, lineHeight: 18, color: paper.ink, marginTop: 8 },
    bad: { color: mode === 'dark' ? '#FF9A8F' : '#8C1D18' },
  }
})
