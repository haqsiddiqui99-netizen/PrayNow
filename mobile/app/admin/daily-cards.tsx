import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useMemo, useState } from 'react'
import { ActivityIndicator, FlatList, Platform, Pressable, Share, Text, TextInput, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { CARD_KINDS, fetchReviewCards, reviewCard, type CardKind, type CardStatus, type ReviewCard } from '@/src/services/dailyCards'
import { isAppAdmin } from '@/src/utils/roles'
import { shareToWhatsApp } from '@/src/utils/share'

const KIND: Record<CardKind, string> = { dua: 'Dua', hadith: 'Hadith', namaz: 'Namaz', seerah: 'Seerah', question: 'Question' }
const STATUS: Record<CardStatus, string> = { waiting: 'To check', approved: 'Approved', hidden: 'Not used' }
/** As many as one WhatsApp message holds comfortably. */
const BATCH = 10
const failText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.')

/** The owner reads every card before anyone sees it. */
export default function DailyCardsScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { user } = useAuth()
  const router = useRouter()
  const isOwner = isAppAdmin(user)
  const [cards, setCards] = useState<ReviewCard[] | null>(null)
  const [status, setStatus] = useState<CardStatus>('waiting')
  const [kind, setKind] = useState<CardKind>('dua')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      setCards(await fetchReviewCards())
      setError('')
    } catch (e) {
      setError(failText(e))
    }
  }, [])
  useFocusEffect(
    useCallback(() => {
      if (isOwner) void load()
      else router.replace('/admin')
    }, [isOwner, load, router]),
  )

  const count = (s: CardStatus, k?: CardKind) => cards?.filter((card) => card.status === s && (!k || card.kind === k)).length ?? 0
  const shown = useMemo(() => cards?.filter((card) => card.status === status && card.kind === kind) ?? [], [cards, status, kind])
  const missing = CARD_KINDS.filter((k) => count('approved', k) === 0)
  const days = Math.min(...CARD_KINDS.map((k) => count('approved', k)))

  const send = async () => {
    const text = [
      'Assalamu alaikum. Please check these cards for the PrayNow app. Is the meaning right, and is the source right?',
      ...shown.slice(0, BATCH).map((card, i) => [`${i + 1}. (${card.id})`, card.arabic, card.text, card.answer && `Answer: ${card.answer}`, card.source].filter(Boolean).join('\n')),
    ].join('\n\n')
    try {
      // The phone's share sheet takes long text; the WhatsApp link can cut it.
      if (Platform.OS === 'web') await shareToWhatsApp(text)
      else await Share.share({ message: text })
    } catch {
      setError('Could not open WhatsApp.')
    }
  }

  const Chips = <T extends string>({ options, value, onPick, label }: { options: readonly T[]; value: T; onPick: (v: T) => void; label: (v: T) => string }) => (
    <View style={styles.chips} accessibilityRole="radiogroup">
      {options.map((option) => (
        <Pressable key={option} onPress={() => onPick(option)} accessibilityRole="radio" aria-checked={value === option} style={[styles.chip, value === option && styles.chipOn]}>
          <Text style={[styles.chipText, value === option && styles.chipTextOn]}>{label(option)}</Text>
        </Pressable>
      ))}
    </View>
  )

  return (
    <FlatList
      style={styles.page}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      data={shown}
      keyExtractor={(card) => card.id}
      refreshing={false}
      onRefresh={() => void load()}
      ListHeaderComponent={
        <View>
          <Text style={styles.lead}>
            People see one card of each kind a day. Please have a scholar check the cards before you approve them. The sources were looked up, but the simple wording is new.
          </Text>
          {cards ? (
            <>
              <Text style={styles.state}>
                {missing.length
                  ? `Not on Home yet. Approve at least one: ${missing.map((k) => KIND[k]).join(', ')}.`
                  : `On Home now. Enough for ${days} ${days === 1 ? 'day' : 'days'} before a card comes again.`}
              </Text>
              {Chips({ options: ['waiting', 'approved', 'hidden'] as const, value: status, onPick: setStatus, label: (s) => `${STATUS[s]} (${count(s)})` })}
              {Chips({ options: CARD_KINDS, value: kind, onPick: setKind, label: (k) => `${KIND[k]} (${count(status, k)})` })}
              {shown.length ? (
                <Pressable onPress={() => void send()} accessibilityRole="button" style={[styles.btn, styles.send]}>
                  <Text style={styles.btnText}>{shown.length > BATCH ? `Send the first ${BATCH} to a scholar` : 'Send these to a scholar'}</Text>
                </Pressable>
              ) : null}
            </>
          ) : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {!cards && !error ? <ActivityIndicator color={paper.ink} style={styles.loader} /> : null}
        </View>
      }
      ListEmptyComponent={cards ? <Text style={styles.empty}>No cards here.</Text> : null}
      renderItem={({ item }) => <Card card={item} onSaved={(next) => setCards((list) => list?.map((card) => (card.id === next.id ? next : card)) ?? null)} />}
    />
  )
}

function Card({ card, onSaved }: { card: ReviewCard; onSaved: (card: ReviewCard) => void }) {
  const styles = useStyles()
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(card.text)
  const [answer, setAnswer] = useState(card.answer)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async (status: 'approved' | 'hidden') => {
    setBusy(true)
    setError('')
    try {
      onSaved(await reviewCard(card.id, status, text, answer))
      setEditing(false)
    } catch (e) {
      setError(failText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <View style={styles.card}>
      {card.arabic ? <Text style={styles.arabic}>{card.arabic}</Text> : null}
      {editing ? (
        <>
          <TextInput style={styles.input} value={text} onChangeText={setText} multiline maxLength={600} accessibilityLabel="Words on the card" />
          {card.answer ? <TextInput style={styles.input} value={answer} onChangeText={setAnswer} multiline maxLength={300} accessibilityLabel="Answer" /> : null}
        </>
      ) : (
        <>
          <Text style={styles.text}>{card.text}</Text>
          {card.answer ? <Text style={styles.answer}>{card.answer}</Text> : null}
        </>
      )}
      <Text style={styles.meta} selectable>{`${card.source} · ${card.id}`}</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <View style={styles.actions}>
        {editing || card.status !== 'approved' ? (
          <Pressable disabled={busy} onPress={() => void save('approved')} accessibilityRole="button" style={[styles.btn, styles.main, busy && styles.dim]}>
            <Text style={[styles.btnText, styles.mainText]}>{editing ? 'Save and approve' : 'Approve'}</Text>
          </Pressable>
        ) : null}
        <Pressable
          disabled={busy}
          onPress={() => {
            setText(card.text)
            setAnswer(card.answer)
            setEditing((on) => !on)
          }}
          accessibilityRole="button"
          style={styles.btn}>
          <Text style={styles.btnText}>{editing ? 'Cancel' : 'Change words'}</Text>
        </Pressable>
        {!editing && card.status !== 'hidden' ? (
          <Pressable disabled={busy} onPress={() => void save('hidden')} accessibilityRole="button" style={[styles.btn, busy && styles.dim]}>
            <Text style={styles.btnText}>Do not use</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    page: { flex: 1, backgroundColor: paper.page },
    content: { padding: 16, paddingBottom: 40, width: '100%', maxWidth: 880, alignSelf: 'center' },
    lead: { ...med, fontSize: 14, lineHeight: 20, color: paper.muted, marginBottom: 10 },
    state: { ...bold, fontSize: 14, lineHeight: 20, color: paper.ink, marginBottom: 14 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
    chip: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, backgroundColor: paper.chip },
    chipOn: { backgroundColor: paper.ink },
    chipText: { ...bold, fontSize: 13, color: paper.ink },
    chipTextOn: { color: paper.onInk },
    send: { alignSelf: 'flex-start', marginBottom: 14 },
    error: { ...med, fontSize: 13.5, lineHeight: 19, color: mode === 'dark' ? '#FF9A8F' : '#8C1D18', marginVertical: 8 },
    loader: { marginTop: 32 },
    empty: { ...med, fontSize: 14, color: paper.muted, textAlign: 'center', paddingVertical: 32 },
    card: { backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 20, padding: 16, marginBottom: 10 },
    arabic: { fontSize: 23, lineHeight: 44, color: paper.ink, textAlign: 'right', writingDirection: 'rtl', marginBottom: 8 },
    text: { ...med, fontSize: 15.5, lineHeight: 23, color: paper.ink },
    answer: { ...bold, fontSize: 15, lineHeight: 21, color: paper.ink, marginTop: 6 },
    input: { ...med, fontSize: 15, lineHeight: 22, color: paper.ink, backgroundColor: paper.chip, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, marginBottom: 8, minHeight: 72, textAlignVertical: 'top' },
    meta: { ...med, fontSize: 13, lineHeight: 18, color: paper.muted, marginTop: 8 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
    btn: { minHeight: 42, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 999, backgroundColor: paper.chip },
    btnText: { ...bold, fontSize: 13.5, color: paper.ink },
    main: { backgroundColor: paper.ink },
    mainText: { color: paper.onInk },
    dim: { opacity: 0.5 },
  }
})
