import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { ActivityIndicator, Pressable, Switch, Text, TextInput, View } from 'react-native'
import { IftarDays, useIftarDayText } from '@/src/components/IftarDays'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { refreshEid } from '@/src/hooks/useEid'
import { useRamadan } from '@/src/hooks/useRamadan'
import { cancelIftarOffer, fetchMyIftarOffers, offerIftar, type IftarGive, type IftarWhat, type MyIftarOffer } from '@/src/services/ramadanBoard'
import { confirmAction } from '@/src/utils/confirm'
import { freeDays, iftarDayState } from '@/src/utils/iftarDays'

const STATUS = { waiting: 'give.waiting', accepted: 'give.accepted', declined: 'give.declined' } as const

/** A family picks a day of Ramadan and offers the iftar, whole or a part. Food and money are between them and the mosque. */
export function GiveIftar({ mosqueId, give }: { mosqueId: string; give: IftarGive }) {
  const styles = useStyles()
  const paper = paperColors(useTheme().mode)
  const router = useRouter()
  const { t, digits } = useLanguage()
  const { user } = useAuth()
  const { span, day: today } = useRamadan()
  const dayText = useIftarDayText()
  const [mine, setMine] = useState<MyIftarOffer[]>([])
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState(0)
  const [what, setWhat] = useState<IftarWhat>('whole')
  const [note, setNote] = useState('')
  const [showName, setShowName] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const signedIn = Boolean(user)

  useFocusEffect(
    useCallback(() => {
      let alive = true
      if (!signedIn) setMine([])
      else
        fetchMyIftarOffers()
          .then((rows) => alive && setMine(rows))
          .catch(() => {})
      return () => {
        alive = false
      }
    }, [signedIn]),
  )

  const here = mine.filter((offer) => offer.mosqueId === mosqueId)
  const stateOf = (day: number) => (here.some((offer) => offer.day === day) ? 'taken' : iftarDayState(give, day, today))
  const free = freeDays(give, today)
  const partOnly = give.part.includes(picked)
  const kind = partOnly ? 'part' : what

  const run = async (work: () => Promise<MyIftarOffer[]>) => {
    setBusy(true)
    setError('')
    try {
      setMine(await work())
      setOpen(false)
      setPicked(0)
      setNote('')
    } catch (e) {
      setError(e instanceof Error ? e.message : t('auth.failed'))
    } finally {
      setBusy(false)
      void refreshEid(true)
    }
  }
  const send = () => {
    if (!picked) return setError(t('give.chooseDay'))
    if (kind === 'part' && !note.trim()) return setError(t('give.needPart'))
    void run(() => offerIftar({ mosqueId, day: picked, what: kind, note: note.trim(), showName }))
  }
  const cancel = async (offer: MyIftarOffer) => {
    if (await confirmAction(t('give.cancel'), t('give.cancelAsk'), t('give.cancel'), t('itikaf.keep'))) await run(() => cancelIftarOffer(offer.id))
  }

  return (
    <View style={styles.box}>
      <View style={styles.between}>
        <Text style={styles.label}>{t('give.title')}</Text>
        <Text style={[styles.tag, free ? styles.tagGood : styles.tagFull]}>{free ? t('give.freeCount', { count: digits(free) }) : t('give.full')}</Text>
      </View>
      {give.people ? <Text style={styles.sub}>{t('give.people', { count: digits(give.people) })}</Text> : null}

      {here.map((offer) => (
        <View key={offer.id} style={styles.offer}>
          <View style={styles.grow}>
            <Text style={styles.strong}>{dayText(span.start, offer.day)}</Text>
            <Text style={styles.sub}>{[t(offer.what === 'whole' ? 'give.whole' : 'give.aPart'), offer.note].filter(Boolean).join(' · ')}</Text>
            <Text style={[styles.sub, offer.status === 'accepted' && styles.good]}>{t(STATUS[offer.status])}</Text>
          </View>
          {offer.status !== 'declined' && offer.day >= today ? (
            <Pressable onPress={() => void cancel(offer)} disabled={busy} accessibilityRole="button" style={[styles.small, busy && styles.dim]}>
              <Text style={styles.softText}>{t('admin.cancel')}</Text>
            </Pressable>
          ) : null}
        </View>
      ))}

      {free && !open ? (
        <Pressable onPress={() => (signedIn ? setOpen(true) : router.push('/login'))} accessibilityRole="button" style={styles.main}>
          <Text style={styles.mainText}>{t(signedIn ? 'give.choose' : 'give.signIn')}</Text>
        </Pressable>
      ) : null}

      {open ? (
        <>
          <IftarDays
            start={span.start}
            days={give.days}
            stateOf={stateOf}
            canPick={(state) => state === 'free' || state === 'part'}
            picked={picked}
            onPick={(day) => {
              setPicked(day)
              setError('')
            }}
          />
          {span.confirmed ? null : <Text style={styles.sub}>{t('ramadan.startMoon')}</Text>}
          {picked ? (
            <>
              <Text style={styles.picked} aria-live="polite">
                {dayText(span.start, picked)}
              </Text>
              {partOnly ? (
                <Text style={styles.sub}>{t('give.partOnly')}</Text>
              ) : (
                <View style={styles.chips} accessibilityRole="radiogroup">
                  {(['whole', 'part'] as const).map((id) => (
                    <Pressable
                      key={id}
                      onPress={() => setWhat(id)}
                      accessibilityRole="radio"
                      aria-checked={what === id}
                      style={[styles.chip, what === id && styles.chipOn]}>
                      <Text style={[styles.chipText, what === id && styles.chipTextOn]}>{t(id === 'whole' ? 'give.whole' : 'give.aPart')}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
              <TextInput
                style={styles.input}
                value={note}
                onChangeText={(text) => {
                  setNote(text)
                  setError('')
                }}
                placeholder={t(kind === 'part' ? 'give.partPh' : 'itikaf.notePh')}
                placeholderTextColor={paper.muted}
                maxLength={200}
                multiline
              />
              <View style={[styles.between, styles.nameRow]}>
                <View style={styles.grow}>
                  <Text style={styles.strong}>{t('give.showName')}</Text>
                  <Text style={styles.sub}>{t('give.showNameSub')}</Text>
                </View>
                <Switch value={showName} onValueChange={setShowName} accessibilityLabel={t('give.showName')} trackColor={{ true: '#1B5E52', false: paper.faint }} thumbColor="#FFFFFF" />
              </View>
              <Text style={styles.sub}>{t('give.privacy')}</Text>
              <Pressable onPress={send} disabled={busy} accessibilityRole="button" style={[styles.main, busy && styles.dim]}>
                {busy ? <ActivityIndicator color={paper.onInk} /> : <Text style={styles.mainText}>{t('give.send')}</Text>}
              </Pressable>
            </>
          ) : (
            <Text style={styles.picked}>{t('give.chooseDay')}</Text>
          )}
          <Pressable
            onPress={() => {
              setOpen(false)
              setPicked(0)
              setError('')
            }}
            disabled={busy}
            accessibilityRole="button"
            style={styles.plain}>
            <Text style={styles.softText}>{t('give.close')}</Text>
          </Pressable>
        </>
      ) : null}
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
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
    box: { borderTopWidth: 1, borderTopColor: paper.line, marginTop: 10, paddingTop: 12 },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    grow: { flex: 1, minWidth: 0 },
    label: { ...bold, flexShrink: 1, fontSize: 15.5, color: paper.ink },
    strong: { ...bold, fontSize: 14, lineHeight: 20, color: paper.ink },
    sub: { ...med, fontSize: 13, lineHeight: 18, color: paper.muted, marginTop: 2 },
    good: { ...bold, color: dark ? '#9FE0C8' : '#1B5E52' },
    tag: { ...bold, fontSize: 12, paddingHorizontal: 11, paddingVertical: 4, borderRadius: 999, overflow: 'hidden' },
    tagGood: { backgroundColor: dark ? '#17382F' : '#E3EFEA', color: dark ? '#9FE0C8' : '#1B5E52' },
    tagFull: { backgroundColor: paper.chip, color: paper.muted },
    offer: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, backgroundColor: dark ? '#17382F' : '#F0F6F3', padding: 12, marginTop: 10 },
    small: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, backgroundColor: paper.card },
    picked: { ...bold, fontSize: 15, lineHeight: 21, color: paper.ink, marginTop: 14 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
    chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 15, borderRadius: 999, backgroundColor: paper.chip },
    chipOn: { backgroundColor: paper.ink },
    chipText: { ...bold, fontSize: 13.5, color: paper.ink },
    chipTextOn: { color: paper.onInk },
    input: { ...med, fontSize: 14, color: paper.ink, backgroundColor: paper.chip, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, marginTop: 10 },
    nameRow: { marginTop: 12, marginBottom: 6 },
    main: { alignItems: 'center', justifyContent: 'center', minHeight: 46, borderRadius: 999, backgroundColor: paper.ink, marginTop: 12 },
    mainText: { ...bold, fontSize: 14.5, color: paper.onInk },
    softText: { ...bold, fontSize: 14, color: paper.ink },
    plain: { alignItems: 'center', justifyContent: 'center', minHeight: 44 },
    dim: { opacity: 0.6 },
    error: { ...med, fontSize: 13, lineHeight: 18, color: dark ? '#FF9A8F' : '#8C1D18', marginTop: 8 },
  }
})
