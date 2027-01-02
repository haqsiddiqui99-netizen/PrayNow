import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { ActivityIndicator, Pressable, Switch, Text, TextInput, View } from 'react-native'
import { PrivateVoicePlayer } from '@/src/components/VoiceNotePlayer'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { askImam, deleteMyQuestion, fetchAskImam, fetchMyQuestions, type AskImam, type MyQuestion } from '@/src/services/imamQuestions'
import { confirmAction } from '@/src/utils/confirm'

const MAX = 600
const SHOWN = 3
const STATUS = { waiting: 'imam.waiting', declined: 'imam.declined', closed: 'imam.closed' } as const

/** A private question to this mosque's imam, and answers the imam shared. Nothing when there is none of it. */
export function AskImamCard({ mosqueId }: { mosqueId: string }) {
  const styles = useStyles()
  const paper = paperColors(useTheme().mode)
  const router = useRouter()
  const { user } = useAuth()
  const { t, digits } = useLanguage()
  const [ask, setAsk] = useState<AskImam | null>(null)
  const [mine, setMine] = useState<MyQuestion[]>([])
  const [open, setOpen] = useState(false)
  const [all, setAll] = useState(false)
  const [allMine, setAllMine] = useState(false)
  const [shown, setShown] = useState<string | null>(null)
  const [question, setQuestion] = useState('')
  const [showName, setShowName] = useState(false)
  const [mayShare, setMayShare] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const signedIn = Boolean(user)

  const load = useCallback(async () => setAsk(await fetchAskImam(mosqueId)), [mosqueId])
  useFocusEffect(
    useCallback(() => {
      let alive = true
      void load().catch(() => {})
      if (!signedIn) setMine([])
      else
        fetchMyQuestions()
          .then((rows) => alive && setMine(rows))
          .catch(() => {})
      return () => {
        alive = false
      }
    }, [load, signedIn]),
  )

  const run = async (work: () => Promise<MyQuestion[]>) => {
    setBusy(true)
    setError('')
    try {
      setMine(await work())
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : t('auth.failed'))
      return false
    } finally {
      setBusy(false)
      void load().catch(() => {})
    }
  }
  const send = async () => {
    if (question.trim().length < 5) return setError(t('imam.needQuestion'))
    if (!(await run(() => askImam({ mosqueId, question: question.trim(), showName, mayShare })))) return
    setOpen(false)
    setQuestion('')
    setMayShare(false)
  }
  const remove = async (row: MyQuestion) => {
    if (await confirmAction(t('imam.delete'), t('imam.deleteAsk'), t('imam.delete'), t('itikaf.keep'))) await run(() => deleteMyQuestion(row.id))
  }

  const here = mine.filter((row) => row.mosqueId === mosqueId)
  if (!ask || (!ask.on && !ask.answers.length && !here.length)) return null
  const waiting = here.some((row) => row.status === 'waiting')

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t('imam.title')}</Text>
      {ask.on ? <Text style={styles.sub}>{[t('imam.private'), ask.days ? t(ask.days === 1 ? 'imam.usualDay' : 'imam.usual', { days: digits(ask.days) }) : ''].filter(Boolean).join(' ')}</Text> : null}
      {ask.note ? <Text style={styles.sub}>{ask.note}</Text> : null}

      {(allMine ? here : here.slice(0, 2)).map((row) => (
        <View key={row.id} style={styles.mine}>
          <Text style={styles.question}>{row.question}</Text>
          {row.status === 'answered' ? (
            <>
              <Text style={styles.by}>{row.by ? t('imam.answerBy', { name: row.by }) : t('imam.answer')}</Text>
              {row.audioPath ? <PrivateVoicePlayer key={row.audioPath} source={row.audioPath} /> : null}
              {row.answer ? <Text style={styles.answer}>{row.answer}</Text> : null}
              {row.seeMe ? <Text style={styles.answer}>{t('imam.seeMeText')}</Text> : null}
              {row.isPublic ? <Text style={styles.sub}>{t('imam.isShared')}</Text> : null}
            </>
          ) : (
            <Text style={styles.by}>{t(STATUS[row.status])}</Text>
          )}
          <Pressable onPress={() => void remove(row)} disabled={busy} accessibilityRole="button" style={styles.plain}>
            <Text style={styles.link}>{t('imam.delete')}</Text>
          </Pressable>
        </View>
      ))}
      {here.length > 2 && !allMine ? (
        <Pressable onPress={() => setAllMine(true)} accessibilityRole="button" style={styles.soft}>
          <Text style={styles.softText}>{t('ramadan.showAll', { count: digits(here.length) })}</Text>
        </Pressable>
      ) : null}

      {ask.on && !waiting && !open ? (
        ask.left ? (
          <Pressable onPress={() => (signedIn ? setOpen(true) : router.push('/login'))} accessibilityRole="button" style={styles.main}>
            <Text style={styles.mainText}>{t(signedIn ? 'imam.ask' : 'imam.signIn')}</Text>
          </Pressable>
        ) : (
          <Text style={styles.by}>{t('imam.full')}</Text>
        )
      ) : null}

      {open ? (
        <>
          <TextInput
            style={styles.input}
            value={question}
            onChangeText={(text) => {
              setQuestion(text)
              setError('')
            }}
            placeholder={t('imam.placeholder')}
            placeholderTextColor={paper.muted}
            maxLength={MAX}
            multiline
            textAlignVertical="top"
          />
          <Text style={styles.sub}>{t('imam.inPerson')}</Text>
          <Choice label={t('imam.giveName')} sub={t('imam.giveNameSub')} on={showName} onChange={setShowName} />
          <Choice label={t('imam.share')} sub={t('imam.shareSub')} on={mayShare} onChange={setMayShare} />
          <Pressable onPress={() => void send()} disabled={busy} accessibilityRole="button" style={[styles.main, busy && styles.dim]}>
            {busy ? <ActivityIndicator color={paper.onInk} /> : <Text style={styles.mainText}>{t('imam.send')}</Text>}
          </Pressable>
          <Pressable
            onPress={() => {
              setOpen(false)
              setError('')
            }}
            disabled={busy}
            accessibilityRole="button"
            style={styles.plain}>
            <Text style={styles.link}>{t('admin.cancel')}</Text>
          </Pressable>
        </>
      ) : null}
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}

      {ask.answers.length ? <Text style={styles.label}>{t('imam.shared')}</Text> : null}
      {(all ? ask.answers : ask.answers.slice(0, SHOWN)).map((row) => {
        const on = shown === row.id
        return (
          <View key={row.id} style={styles.row}>
            <Pressable onPress={() => setShown(on ? null : row.id)} accessibilityRole="button" aria-expanded={on} style={styles.between}>
              <Text style={[styles.question, styles.grow]}>{row.question}</Text>
              <Ionicons name={on ? 'chevron-up' : 'chevron-down'} size={18} color={paper.muted} />
            </Pressable>
            {on ? (
              <>
                {row.audioPath ? <PrivateVoicePlayer key={row.audioPath} source={row.audioPath} /> : null}
                {row.answer ? <Text style={styles.answer}>{row.answer}</Text> : null}
                {row.by ? <Text style={styles.sub}>{t('imam.answerBy', { name: row.by })}</Text> : null}
              </>
            ) : null}
          </View>
        )
      })}
      {ask.answers.length > SHOWN && !all ? (
        <Pressable onPress={() => setAll(true)} accessibilityRole="button" style={styles.soft}>
          <Text style={styles.softText}>{t('ramadan.showAll', { count: digits(ask.answers.length) })}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

function Choice({ label, sub, on, onChange }: { label: string; sub: string; on: boolean; onChange: (value: boolean) => void }) {
  const styles = useStyles()
  const paper = paperColors(useTheme().mode)
  return (
    <View style={[styles.between, styles.choice]}>
      <View style={styles.grow}>
        <Text style={styles.by}>{label}</Text>
        <Text style={styles.sub}>{sub}</Text>
      </View>
      <Switch value={on} onValueChange={onChange} accessibilityLabel={label} trackColor={{ true: '#1B5E52', false: paper.faint }} thumbColor="#FFFFFF" />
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
    sub: { ...med, fontSize: 13, lineHeight: 18, color: paper.muted, marginTop: 2 },
    mine: { borderRadius: 16, backgroundColor: dark ? '#17382F' : '#F0F6F3', padding: 14, paddingBottom: 4, marginTop: 12 },
    question: { ...bold, fontSize: 14.5, lineHeight: 20, color: paper.ink },
    by: { ...bold, fontSize: 13.5, lineHeight: 19, color: paper.ink, marginTop: 6 },
    answer: { ...med, fontSize: 14.5, lineHeight: 21, color: paper.ink, marginTop: 6 },
    label: { ...bold, fontSize: 15, color: paper.ink, marginTop: 16 },
    row: { borderTopWidth: 1, borderTopColor: paper.line, marginTop: 8, paddingTop: 4, paddingBottom: 6 },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44 },
    grow: { flex: 1, minWidth: 0 },
    choice: { marginTop: 8 },
    input: { ...med, minHeight: 110, fontSize: 14.5, lineHeight: 21, color: paper.ink, backgroundColor: paper.chip, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, marginTop: 12 },
    main: { alignItems: 'center', justifyContent: 'center', minHeight: 46, borderRadius: 999, backgroundColor: paper.ink, marginTop: 12 },
    mainText: { ...bold, fontSize: 14.5, color: paper.onInk },
    soft: { alignItems: 'center', justifyContent: 'center', minHeight: 44, borderRadius: 999, backgroundColor: paper.chip, marginTop: 10 },
    softText: { ...bold, fontSize: 14, color: paper.ink },
    plain: { alignItems: 'center', justifyContent: 'center', minHeight: 44 },
    link: { ...bold, fontSize: 13.5, color: paper.muted },
    dim: { opacity: 0.6 },
    error: { ...med, fontSize: 13, lineHeight: 18, color: dark ? '#FF9A8F' : '#8C1D18', marginTop: 8 },
  }
})
