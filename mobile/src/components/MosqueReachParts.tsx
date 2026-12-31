import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { AppState, Pressable, Text, View } from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { useClasses, useClassText } from '@/src/hooks/useClasses'
import { useSharedNow } from '@/src/hooks/useSharedNow'
import { cachedMosqueEvents, eventsForMosque, loadMosqueEvents, subscribeMosqueEvents } from '@/src/services/mosqueEvents'
import { fetchMosqueWeek, setWeekNotes, type MosqueWeek } from '@/src/services/mosqueReach'
import type { Mosque } from '@/src/types'
import { groupMessage, shareToWhatsApp } from '@/src/utils/share'

type Box = ComponentType<{ children: ReactNode }>

/** The week's numbers, read again whenever the page or the app is opened. */
export function useMosqueWeek(mosqueId: string | undefined) {
  const [week, setWeek] = useState<{ id: string; data: MosqueWeek } | null>(null)
  useFocusEffect(
    useCallback(() => {
      if (!mosqueId) return undefined
      let alive = true
      const load = () =>
        void fetchMosqueWeek(mosqueId)
          .then((data) => alive && setWeek({ id: mosqueId, data }))
          .catch(() => {})
      load()
      const sub = AppState.addEventListener('change', (state) => state === 'active' && load())
      return () => {
        alive = false
        sub.remove()
      }
    }, [mosqueId]),
  )
  const setNotes = useCallback(
    (notes: boolean | null) => setWeek((prev) => (prev ? { ...prev, data: { ...prev.data, notes } } : prev)),
    [],
  )
  return { week: week && week.id === mosqueId ? week.data : null, setNotes }
}

/** What the mosque did for people this week. A number that is still zero is left out, and with none there is no card. */
export function MosqueWeekCard({ week, Box }: { week: MosqueWeek | null; Box: Box }) {
  const styles = useStyles()
  const { t, digits } = useLanguage()
  const tiles = week
    ? [
        { value: week.heard, label: t('reached.heard') },
        { value: week.thanked, label: t('reached.thanked') },
        { value: week.followers, label: t('reached.follow') },
      ].filter((tile) => tile.value > 0)
    : []
  if (!tiles.length) return null
  return (
    <Box>
      <Text style={styles.title}>{t('reached.weekTitle')}</Text>
      <View style={styles.tiles}>
        {tiles.map((tile) => (
          <View key={tile.label} style={styles.tile} accessible accessibilityLabel={`${digits(tile.value)} ${tile.label}`}>
            <Text style={styles.value}>{digits(tile.value)}</Text>
            <Text style={styles.label}>{tile.label}</Text>
          </View>
        ))}
      </View>
    </Box>
  )
}

/** Today's namaz times, classes and events as one message for the mosque's own WhatsApp group. */
export function GroupMessageCard({ mosque, Box }: { mosque: Mosque; Box: Box }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const lang = useLanguage()
  const { t } = lang
  const now = useSharedNow()
  const { classes } = useClasses()
  const classText = useClassText()
  const [events, setEvents] = useState(cachedMosqueEvents)
  useEffect(() => {
    void loadMosqueEvents()
    return subscribeMosqueEvents(setEvents)
  }, [])

  const id = String(mosque.id)
  const today = now.toDateString()
  const clock = (at: Date) => lang.formatClock(`${((at.getHours() + 11) % 12) + 1}:${String(at.getMinutes()).padStart(2, '0')} ${at.getHours() < 12 ? 'AM' : 'PM'}`)
  const extras = [
    ...eventsForMosque(events, id, now)
      .filter(({ next }) => next.toDateString() === today)
      .map(({ event, next }) => `${event.title}: ${clock(next)}`),
    ...(classes ?? [])
      .filter((item) => item.mosqueId === id && item.days.includes(now.getDay()))
      .map((item) => {
        // Today's class, so the weekdays are left out.
        const { who, when } = classText({ ...item, days: [now.getDay()] })
        return `${t(`class.kind.${item.kind}`)} (${who}): ${when.split(' · ').slice(1).join(' · ')}`
      }),
  ]
  const message = groupMessage(lang, mosque, now, extras)
  if (!message) return null
  return (
    <Box>
      <Text style={styles.title}>{t('reached.groupTitle')}</Text>
      <Text style={styles.message}>{message.replace(/\*/g, '')}</Text>
      <Pressable onPress={() => void shareToWhatsApp(message).catch(() => {})} accessibilityRole="button" style={({ pressed }) => [styles.send, pressed && styles.pressed]}>
        <Ionicons name="logo-whatsapp" size={18} color={paperColors(mode).page} />
        <Text style={styles.sendText}>{t('reached.groupSend')}</Text>
      </Pressable>
    </Box>
  )
}

/** Turns off both notifications about this mosque's week, for this admin only. */
export function ReachNotesSwitch({ mosqueId, on, onChanged, Box }: { mosqueId: string; on: boolean; onChanged: (on: boolean | null) => void; Box: Box }) {
  const styles = useStyles()
  const { t } = useLanguage()
  const [busy, setBusy] = useState(false)
  const change = async () => {
    if (busy) return
    setBusy(true)
    onChanged(!on)
    try {
      onChanged((await setWeekNotes(mosqueId, !on)).notes)
    } catch (e) {
      onChanged(on)
      showToast(e instanceof Error && e.message ? e.message : t('ann.fail'), 'cloud-offline-outline')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Box>
      <Pressable onPress={() => void change()} accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={t('reached.notes')} style={styles.row}>
        <View style={styles.rowText}>
          <Text style={styles.rowTitle}>{t('reached.notes')}</Text>
          <Text style={styles.label}>{t('reached.notesSub')}</Text>
        </View>
        <View style={[styles.sw, on && styles.swOn]}>
          <View style={[styles.knob, on && styles.knobOn]} />
        </View>
      </Pressable>
    </Box>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    title: { fontFamily: 'Figtree_700Bold', fontSize: 15, lineHeight: 20, color: paper.ink },
    tiles: { flexDirection: 'row', gap: 8, marginTop: 10 },
    tile: { flex: 1, minWidth: 0, paddingVertical: 9, paddingHorizontal: 11, borderRadius: 14, backgroundColor: paper.chip },
    value: { fontFamily: 'Figtree_700Bold', fontSize: 21, lineHeight: 26, color: paper.ink },
    label: { fontFamily: 'Figtree_500Medium', fontSize: 12, lineHeight: 16, color: paper.muted },
    message: { fontFamily: 'Figtree_500Medium', fontSize: 13, lineHeight: 19, color: paper.muted, marginTop: 6 },
    send: { flexDirection: 'row', gap: 8, minHeight: 46, marginTop: 12, paddingHorizontal: 14, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.ink },
    sendText: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: paper.page },
    pressed: { opacity: 0.75 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    rowText: { flex: 1, minWidth: 0 },
    rowTitle: { fontFamily: 'Figtree_600SemiBold', fontSize: 14.5, lineHeight: 20, color: paper.ink },
    sw: { width: 44, height: 26, borderRadius: 13, padding: 3, justifyContent: 'center', backgroundColor: paper.line },
    swOn: { backgroundColor: paper.accent },
    knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#FFFFFF' },
    knobOn: { alignSelf: 'flex-end' },
  }
})
