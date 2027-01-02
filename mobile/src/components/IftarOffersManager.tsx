import { Ionicons } from '@expo/vector-icons'
import { useState } from 'react'
import { Linking, Pressable, Text, View } from 'react-native'
import { IftarDays, useIftarDayText } from '@/src/components/IftarDays'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { answerIftarOffer, setIftarDay, type IftarOffer, type ManagerBoard, type ManagerIftar } from '@/src/services/ramadanBoard'
import type { EidNow } from '@/src/services/eid'
import { managerDayState } from '@/src/utils/iftarDays'
import { daysUntil, startOfDay } from '@/src/utils/hijriCalendar'
import { dayOf } from '@/src/utils/ramadanDates'

/** A mosque's iftar days: offers to answer, who gives each day, and days it marks as taken itself. */
export function IftarOffersManager({
  mosqueId,
  ramadan,
  iftar,
  busy,
  error,
  run,
}: {
  mosqueId: string
  ramadan: { key: string; date: string }
  iftar: ManagerIftar
  busy: boolean
  error: string
  run: (work: () => Promise<ManagerBoard & { now: EidNow }>) => void
}) {
  const styles = useStyles()
  const paper = paperColors(useTheme().mode)
  const { t, digits } = useLanguage()
  const dayText = useIftarDayText()
  const [picked, setPicked] = useState(0)
  const start = dayOf(ramadan.date)
  const today = daysUntil(startOfDay(new Date()), start) + 1
  const waiting = iftar.offers.filter((offer) => offer.status === 'waiting')
  const onDay = iftar.offers.filter((offer) => offer.day === picked && offer.status !== 'waiting')
  const given = onDay.some((offer) => offer.status === 'accepted')
  const closed = iftar.closed.includes(picked)

  const offerRow = (offer: IftarOffer, withDay: boolean) => (
    <View key={offer.id} style={styles.offer}>
      <View style={styles.between}>
        <Text style={styles.name}>{offer.name}</Text>
        {offer.status !== 'waiting' ? <Text style={styles.state}>{t(offer.status === 'accepted' ? 'itikaf.yes' : 'itikaf.no')}</Text> : null}
      </View>
      {withDay ? <Text style={styles.day}>{dayText(start, offer.day)}</Text> : null}
      <Text style={styles.sub}>{[t(offer.what === 'whole' ? 'give.whole' : 'give.aPart'), offer.note].filter(Boolean).join(' · ')}</Text>
      {offer.showName ? null : <Text style={styles.sub}>{t('give.nameHidden')}</Text>}
      {offer.mobile ? (
        <Pressable onPress={() => void Linking.openURL(`tel:${offer.mobile}`)} accessibilityRole="link" style={styles.call}>
          <Ionicons name="call-outline" size={15} color={paper.ink} />
          <Text style={styles.callText}>{offer.mobile}</Text>
        </Pressable>
      ) : null}
      <View style={styles.pair}>
        {(['accepted', 'declined'] as const)
          .filter((status) => status !== offer.status)
          .map((status) => (
            <Pressable
              key={status}
              disabled={busy}
              onPress={() => run(() => answerIftarOffer(offer.id, status))}
              accessibilityRole="button"
              style={[styles.answer, status === 'accepted' && styles.accept, busy && styles.dim]}>
              <Text style={[styles.answerText, status === 'accepted' && styles.acceptText]}>{t(status === 'accepted' ? 'itikaf.accept' : 'itikaf.decline')}</Text>
            </Pressable>
          ))}
      </View>
    </View>
  )

  return (
    <>
      <Text style={styles.title}>{t('give.offers')}</Text>
      <Text style={styles.sub}>{t('itikaf.waitingCount', { count: digits(waiting.length) })}</Text>
      {waiting.map((offer) => offerRow(offer, true))}
      <Text style={styles.label}>{t('give.calendar')}</Text>
      <Text style={styles.sub}>{t('give.calendarHint')}</Text>
      <IftarDays
        start={start}
        days={iftar.days}
        stateOf={(day) => managerDayState(iftar, day, today)}
        canPick={() => true}
        picked={picked}
        onPick={(day) => setPicked((old) => (old === day ? 0 : day))}
      />
      {picked ? (
        <View aria-live="polite">
          <Text style={styles.label}>{dayText(start, picked)}</Text>
          {onDay.map((offer) => offerRow(offer, false))}
          {iftar.off.includes(picked) ? (
            <Text style={styles.sub}>{t('give.noIftar')}</Text>
          ) : given && !closed ? null : (
            <Pressable
              disabled={busy}
              onPress={() => run(() => setIftarDay(mosqueId, ramadan.key, picked, !closed))}
              accessibilityRole="button"
              style={[styles.answer, styles.wide, busy && styles.dim]}>
              <Text style={styles.answerText}>{t(closed ? 'give.open' : 'give.mark')}</Text>
            </Pressable>
          )}
        </View>
      ) : null}
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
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
    label: { ...bold, fontSize: 14.5, lineHeight: 20, color: paper.ink, marginTop: 14 },
    offer: { borderTopWidth: 1, borderTopColor: paper.line, marginTop: 12, paddingTop: 12 },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    name: { ...bold, flexShrink: 1, fontSize: 15, color: paper.ink },
    day: { ...bold, fontSize: 13.5, lineHeight: 19, color: paper.ink, marginTop: 2 },
    state: { ...bold, fontSize: 12.5, color: paper.muted },
    call: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 40 },
    callText: { ...bold, fontSize: 13.5, color: paper.ink },
    pair: { flexDirection: 'row', gap: 8, marginTop: 4 },
    answer: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: paper.chip },
    wide: { flex: 0, marginTop: 10 },
    accept: { backgroundColor: '#1B5E52' },
    answerText: { ...bold, fontSize: 14, color: paper.ink },
    acceptText: { color: '#FFFFFF' },
    dim: { opacity: 0.6 },
    error: { ...med, fontSize: 13, lineHeight: 18, color: mode === 'dark' ? '#FF9A8F' : '#8C1D18', marginTop: 8 },
  }
})
