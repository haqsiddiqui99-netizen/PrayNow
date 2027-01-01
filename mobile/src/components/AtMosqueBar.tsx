import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { useEffect, useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { PopupFrame } from '@/src/components/PopupFrame'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { useJanaza } from '@/src/hooks/useJanaza'
import { useEventWhen, useMosqueEvents } from '@/src/hooks/useMosqueEvents'
import type { Mosque } from '@/src/types'
import { sameDay } from '@/src/utils/hijriCalendar'
import { nextJamaat } from '@/src/utils/jamaats'
import { getMosqueImams } from '@/src/utils/mosqueStaff'
import { janazaTimeLine } from '@/src/utils/share'

/** "You are at Masjid Ghausia", in the shape of the notification bar with a few details below. */
export function AtMosqueBar({
  mosques,
  ask,
  onOpen,
  onAdd,
  onShown,
  onHide,
  onClose,
}: {
  mosques: Mosque[]
  /** Ask for this mosque's missing or old namaz times. */
  ask: boolean
  onOpen: (mosque: Mosque) => void
  onAdd: (mosque: Mosque) => void
  onShown: (mosques: Mosque[], asked: boolean) => void
  onHide: (mosques: Mosque[]) => void
  onClose: () => void
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const dark = mode === 'dark'
  const { t, mosqueName, placeName } = useLanguage()
  const one = mosques.length === 1 ? mosques[0] : null

  // Kept for as long as this mosque is on screen: being asked once ends the asking.
  const [asks] = useState(ask)
  const now = useRef({ mosques, onShown })
  now.current = { mosques, onShown }
  const ids = mosques.map((mosque) => mosque.id).join()
  useEffect(() => {
    now.current.onShown(now.current.mosques, asks)
  }, [ids, asks])

  return (
    <PopupFrame onClose={onClose}>
      <View style={styles.row}>
        <Pressable
          onPress={() => one && onOpen(one)}
          disabled={!one}
          accessibilityRole={one ? 'button' : 'text'}
          style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
          <View style={styles.icon}>
            <MaterialCommunityIcons name="mosque" size={20} color={dark ? '#9FE0CB' : '#155E4D'} />
          </View>
          <View style={styles.copy}>
            <Text style={styles.title} numberOfLines={2}>
              {one ? t('here.title', { mosque: mosqueName(one) }) : t('here.which')}
            </Text>
            {one && asks ? <Text style={styles.detail}>{t('seen.ask')}</Text> : one ? <JamaatLine mosque={one} /> : null}
          </View>
        </Pressable>
        {one ? (
          <Pressable onPress={() => (asks ? onAdd(one) : onOpen(one))} hitSlop={6} accessibilityRole="button" style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
            <Text style={styles.buttonText}>{t(asks ? 'seen.add' : 'inbox.popupView')}</Text>
          </Pressable>
        ) : null}
      </View>
      <View style={styles.more}>
        {one ? (
          <Details mosque={one} />
        ) : (
          mosques.map((mosque) => (
            <Pressable key={mosque.id} onPress={() => onOpen(mosque)} accessibilityRole="button" style={({ pressed }) => [styles.choice, pressed && styles.pressed]}>
              <View style={styles.copy}>
                <Text style={styles.title} numberOfLines={1}>
                  {mosqueName(mosque)}
                </Text>
                {mosque.area ? <Text style={styles.detail} numberOfLines={1}>{placeName(mosque.area)}</Text> : null}
              </View>
              <Ionicons name="chevron-forward" size={16} color={paperColors(mode).muted} />
            </Pressable>
          ))
        )}
        <Pressable onPress={() => onHide(mosques)} hitSlop={4} accessibilityRole="button" style={({ pressed }) => [styles.not, pressed && styles.pressed]}>
          <Text style={styles.notText}>{t('here.not')}</Text>
        </Pressable>
      </View>
    </PopupFrame>
  )
}

/** The next jamaat here, or the area when the mosque has no times. */
function JamaatLine({ mosque }: { mosque: Mosque }) {
  const styles = useStyles()
  const { t, prayerName, formatClock, formatDuration, placeName } = useLanguage()
  const next = nextJamaat(mosque, new Date())
  const words = next && { prayer: prayerName(next.juma ? 'Juma' : next.prayer), time: formatClock(next.time) }
  const line = !next || !words
    ? placeName(mosque.area)
    : next.left < 0
      ? t('here.began', words)
      : next.left === 0
        ? t('here.now', words)
        : next.tomorrow || next.left > 120
          ? t('here.jamaat', words)
          : `${t('here.jamaat', words)}, ${t('home.inDuration', { duration: formatDuration(next.left) })}`
  return line ? (
    <Text style={styles.detail} numberOfLines={2}>
      {line}
    </Text>
  ) : null
}

/** Only what the mosque has added. */
function Details({ mosque }: { mosque: Mosque }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const lang = useLanguage()
  const { t } = lang
  const when = useEventWhen()
  const janaza = useJanaza(mosque.id)[0]
  const { upcoming } = useMosqueEvents(mosque.id)
  const event = upcoming.find(({ next }) => sameDay(next, new Date()))
  const imam = getMosqueImams(mosque)[0]?.name
  const rows: { icon: keyof typeof Ionicons.glyphMap; text: string }[] = []
  if (janaza) rows.push({ icon: 'flower-outline', text: `${t('janaza.title')}: ${janazaTimeLine(lang, janaza, when(new Date(janaza.prayerAt)))}` })
  else if (event) rows.push({ icon: 'megaphone-outline', text: `${event.event.title}: ${when(event.next)}` })
  if (imam) rows.push({ icon: 'person-outline', text: t('here.imam', { name: imam }) })
  rows.push({ icon: 'notifications-off-outline', text: t('here.silent') })
  return rows.map((row) => (
    <View key={row.icon} style={styles.fact}>
      <Ionicons name={row.icon} size={16} color={paperColors(mode).muted} />
      <Text style={styles.factText} numberOfLines={2}>
        {row.text}
      </Text>
    </View>
  ))
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const dark = mode === 'dark'
  return {
    row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
    pressed: { opacity: 0.75 },
    icon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? '#1C3A35' : '#E3F2EC' },
    copy: { flex: 1, minWidth: 0, gap: 1 },
    title: { fontFamily: 'Figtree_700Bold', fontSize: 14, lineHeight: 18, color: paper.ink },
    detail: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 17, color: paper.muted },
    button: { paddingHorizontal: 15, paddingVertical: 9, borderRadius: 999, backgroundColor: paper.accent },
    buttonText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.onAccent },
    more: { borderTopWidth: 1, borderTopColor: paper.line, marginTop: 8, marginLeft: 8, paddingTop: 6 },
    fact: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
    factText: { flex: 1, minWidth: 0, fontFamily: 'Figtree_500Medium', fontSize: 13, lineHeight: 18, color: paper.ink },
    choice: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingVertical: 4 },
    not: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' },
    notText: { fontFamily: 'Figtree_700Bold', fontSize: 12.5, color: paper.muted },
  }
})
