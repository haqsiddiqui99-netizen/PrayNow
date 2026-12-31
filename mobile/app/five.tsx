import { Ionicons } from '@expo/vector-icons'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, FlatList, Pressable, ScrollView, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { showToast } from '@/src/components/AppToast'
import { LoadFailed } from '@/src/components/LoadFailed'
import { PageHeader } from '@/src/components/PageHeader'
import { paperColors } from '@/src/constants/theme'
import { useCityPrayer } from '@/src/context/CityPrayerContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { markSeen, refreshDailyCards, toggleSaved, useDailyCards } from '@/src/hooks/useDailyCards'
import { useGoBack } from '@/src/hooks/useGoBack'
import type { DailyCard } from '@/src/services/dailyCards'
import { getLivePrayerInfo } from '@/src/utils/prayerSchedule'
import { shareToWhatsApp } from '@/src/utils/share'

/** Today's five cards, one at a time. They end: the last page shows the next namaz, not more cards. */
export default function FiveScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const insets = useSafeAreaInsets()
  const { t, digits } = useLanguage()
  const { set, seen, saved, failed } = useDailyCards()
  const [showSaved, setShowSaved] = useState(false)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [index, setIndex] = useState(0)
  const list = useRef<FlatList<DailyCard | null>>(null)
  const started = useRef(false)
  const cards = set?.cards ?? []
  const total = cards.length
  // The page after the last card is the end.
  const pages: (DailyCard | null)[] = total ? [...cards, null] : []

  const go = useCallback((to: number, animated = true) => {
    list.current?.scrollToOffset({ offset: to * size.width, animated })
    setIndex(to)
  }, [size.width])

  // Opens at the first card not read yet; when all are read, at the start.
  useEffect(() => {
    if (started.current || !total || !size.width) return
    started.current = true
    const from = seen < total ? seen : 0
    setTimeout(() => go(from, false), 0)
  }, [total, size.width, seen, go])

  // A turned phone or resized window keeps the same card in view.
  const current = useRef(0)
  current.current = index
  useEffect(() => {
    if (size.width) list.current?.scrollToOffset({ offset: current.current * size.width, animated: false })
  }, [size.width])

  useEffect(() => {
    if (started.current && total && !showSaved) markSeen(Math.min(index + 1, total))
  }, [index, total, showSaved, size.width])

  // Browsers do not say when a swipe has come to rest, so wait for the movement to stop.
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(rest.current), [])
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { x } = e.nativeEvent.contentOffset
    clearTimeout(rest.current)
    rest.current = setTimeout(() => {
      if (size.width) setIndex(Math.min(pages.length - 1, Math.max(0, Math.round(x / size.width))))
    }, 120)
  }

  return (
    <View style={styles.page}>
      <View style={styles.head}>
        <View style={styles.grow}>
          <PageHeader title={t(showSaved ? 'five.saved' : 'five.title')} topInset={insets.top} />
        </View>
        <Pressable
          onPress={() => {
            setShowSaved((on) => !on)
            started.current = false
          }}
          accessibilityRole="button"
          style={styles.toggle}>
          <Ionicons name={showSaved ? 'today-outline' : 'bookmark-outline'} size={16} color={paper.ink} />
          <Text style={styles.toggleText}>{t(showSaved ? 'five.today' : 'five.saved')}</Text>
        </Pressable>
      </View>

      {showSaved ? (
        <FlatList
          data={saved}
          keyExtractor={(card) => card.id}
          contentContainerStyle={[styles.savedList, { paddingBottom: 24 + insets.bottom }]}
          ListEmptyComponent={<Text style={styles.empty}>{t('five.noSaved')}</Text>}
          renderItem={({ item }) => (
            <View style={styles.savedCard}>
              <CardBody card={item} />
              <Actions card={item} saved />
            </View>
          )}
        />
      ) : !total ? (
        <View style={styles.center}>
          {set ? (
            <Text style={styles.empty}>{t('five.none')}</Text>
          ) : failed ? (
            <LoadFailed message={t('five.loadFailed')} onRetry={() => void refreshDailyCards(true)} />
          ) : (
            <ActivityIndicator color={paper.ink} />
          )}
        </View>
      ) : (
        <>
          <View style={styles.bars} accessible accessibilityLabel={digits(t('five.count', { index: Math.min(index + 1, total), total }))}>
            {cards.map((card, i) => <View key={card.id} style={[styles.bar, i <= index && styles.barOn]} />)}
          </View>
          <View style={styles.grow} onLayout={({ nativeEvent: { layout } }) => setSize({ width: layout.width, height: layout.height })}>
            {size.width ? (
              <FlatList
                ref={list}
                data={pages}
                keyExtractor={(card) => card?.id ?? 'end'}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                getItemLayout={(_, i) => ({ length: size.width, offset: size.width * i, index: i })}
                initialNumToRender={6}
                onScroll={onScroll}
                scrollEventThrottle={16}
                renderItem={({ item }) => (
                  <View style={[styles.slide, { width: size.width, height: size.height }]}>
                    <View style={styles.card}>
                      {item ? (
                        <>
                          <CardBody card={item} fill />
                          <Actions card={item} saved={saved.some((row) => row.id === item.id)} />
                        </>
                      ) : (
                        <End />
                      )}
                    </View>
                  </View>
                )}
              />
            ) : null}
          </View>
          <View style={[styles.foot, { paddingBottom: 12 + insets.bottom }]}>
            {index > 0 ? (
              <Pressable onPress={() => go(index - 1)} accessibilityRole="button" style={[styles.btn, styles.quiet]}>
                <Text style={styles.quietText}>{t('five.back')}</Text>
              </Pressable>
            ) : null}
            <NextButton last={index >= total} onNext={() => go(index + 1)} />
          </View>
        </>
      )}
    </View>
  )
}

function NextButton({ last, onNext }: { last: boolean; onNext: () => void }) {
  const styles = useStyles()
  const { t } = useLanguage()
  const goBack = useGoBack()
  return (
    <Pressable onPress={last ? goBack : onNext} accessibilityRole="button" style={[styles.btn, styles.main]}>
      <Text style={styles.mainText}>{t(last ? 'five.close' : 'five.next')}</Text>
    </Pressable>
  )
}

function CardBody({ card, fill = false }: { card: DailyCard; fill?: boolean }) {
  const styles = useStyles()
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const body = (
    <>
      {card.arabic ? <Text style={styles.arabic}>{card.arabic}</Text> : null}
      <Text style={styles.text}>{card.text}</Text>
      {card.answer ? (
        open ? (
          <Text style={styles.answer} accessibilityLiveRegion="polite">
            {card.answer}
          </Text>
        ) : (
          <Pressable onPress={() => setOpen(true)} accessibilityRole="button" style={styles.show}>
            <Text style={styles.showText}>{t('five.showAnswer')}</Text>
          </Pressable>
        )
      ) : null}
      <Text style={styles.source}>{card.source}</Text>
    </>
  )
  return (
    <>
      <Text style={styles.kind}>{t(`five.${card.kind}`)}</Text>
      {fill ? (
        <ScrollView style={styles.grow} contentContainerStyle={styles.fill}>
          {body}
        </ScrollView>
      ) : (
        <View style={styles.savedBody}>{body}</View>
      )}
    </>
  )
}

function Actions({ card, saved }: { card: DailyCard; saved: boolean }) {
  const styles = useStyles()
  const { t } = useLanguage()
  const save = async () => showToast(t((await toggleSaved(card)) ? 'five.savedToast' : 'five.removed'), 'checkmark-circle')
  const share = () => {
    const text = [card.arabic, card.text, card.answer, card.source, 'PrayNow'].filter(Boolean).join('\n\n')
    void shareToWhatsApp(text).catch(() => {})
  }
  return (
    <View style={styles.actions}>
      <Pressable onPress={() => void save()} accessibilityRole="button" accessibilityState={{ selected: saved }} style={styles.act}>
        <Ionicons name={saved ? 'bookmark' : 'bookmark-outline'} size={17} color="#FFFFFF" />
        <Text style={styles.actText}>{t(saved ? 'five.savedOn' : 'five.save')}</Text>
      </Pressable>
      <Pressable onPress={share} accessibilityRole="button" style={styles.act}>
        <Ionicons name="logo-whatsapp" size={17} color="#FFFFFF" />
        <Text style={styles.actText}>{t('five.share')}</Text>
      </Pressable>
    </View>
  )
}

function End() {
  const styles = useStyles()
  const { t, prayerName, formatClock } = useLanguage()
  const { config } = useCityPrayer()
  const { next } = getLivePrayerInfo(new Date(), config)
  return (
    <View style={[styles.grow, styles.end]}>
      <Ionicons name="checkmark-circle-outline" size={44} color="#CDE5DC" />
      <Text style={[styles.text, styles.centerText]}>{t('five.done')}</Text>
      <Text style={[styles.source, styles.centerText]}>{t('five.tomorrow')}</Text>
      <Text style={[styles.answer, styles.centerText]}>{t('five.nextNamaz', { prayer: prayerName(next.name), time: formatClock(next.start) })}</Text>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  const soft = '#CDE5DC'
  return {
    page: { flex: 1, backgroundColor: paper.page },
    grow: { flex: 1, minWidth: 0 },
    head: { flexDirection: 'row', alignItems: 'flex-end' },
    toggle: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 38, paddingHorizontal: 14, marginRight: 16, marginBottom: 6, borderRadius: 999, backgroundColor: paper.chip },
    toggleText: { ...bold, fontSize: 13, color: paper.ink },
    center: { flex: 1, justifyContent: 'center', padding: 24 },
    empty: { ...med, fontSize: 15, lineHeight: 21, color: paper.muted, textAlign: 'center', marginTop: 24 },
    bars: { flexDirection: 'row', gap: 5, paddingHorizontal: 16, paddingVertical: 8, width: '100%', maxWidth: 640, alignSelf: 'center' },
    bar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: paper.chip },
    barOn: { backgroundColor: paper.accent },
    slide: { paddingHorizontal: 16, paddingVertical: 8 },
    card: { flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center', borderRadius: 24, backgroundColor: '#123F37', padding: 20 },
    kind: { ...bold, fontSize: 14, color: soft },
    fill: { flexGrow: 1, justifyContent: 'center', gap: 16, paddingVertical: 16 },
    // Always these scripts, whatever language the app is in.
    arabic: { fontSize: 28, lineHeight: 54, color: '#FFFFFF', textAlign: 'right', writingDirection: 'rtl' },
    text: { fontFamily: 'Newsreader_600SemiBold', fontSize: 23, lineHeight: 33, color: '#FFFFFF', textAlign: 'left', writingDirection: 'ltr' },
    answer: { ...bold, fontSize: 18, lineHeight: 26, color: '#FFFFFF', textAlign: 'left' },
    source: { ...med, fontSize: 13.5, lineHeight: 19, color: soft, textAlign: 'left' },
    show: { alignSelf: 'flex-start', minHeight: 46, justifyContent: 'center', paddingHorizontal: 20, borderRadius: 23, backgroundColor: '#FFFFFF' },
    showText: { ...bold, fontSize: 14, color: '#123F37' },
    actions: { flexDirection: 'row', gap: 8, marginTop: 12 },
    act: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, minHeight: 46, paddingHorizontal: 10, borderRadius: 23, backgroundColor: '#2A574E' },
    actText: { ...bold, fontSize: 14, color: '#FFFFFF' },
    end: { alignItems: 'center', justifyContent: 'center', gap: 14 },
    centerText: { textAlign: 'center' },
    foot: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 6, width: '100%', maxWidth: 640, alignSelf: 'center' },
    btn: { flex: 1, minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 25, paddingHorizontal: 14 },
    main: { backgroundColor: paper.ink },
    mainText: { ...bold, fontSize: 15, color: paper.onInk },
    quiet: { backgroundColor: paper.chip },
    quietText: { ...bold, fontSize: 15, color: paper.ink },
    savedList: { padding: 16, width: '100%', maxWidth: 672, alignSelf: 'center' },
    savedCard: { borderRadius: 24, backgroundColor: '#123F37', padding: 20, marginBottom: 12 },
    savedBody: { gap: 12, marginTop: 10 },
  }
})
