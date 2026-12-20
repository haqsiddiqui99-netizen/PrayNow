import { Ionicons } from '@expo/vector-icons'
import { useEffect, useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { VoiceNotePlayer } from '@/src/components/VoiceNotePlayer'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { useLiveSession } from '@/src/hooks/useLiveAzanSession'
import { removeHeardAnnouncement, saveHeardAnnouncement } from '@/src/services/announcements'
import type { AppNotification } from '@/src/services/api'
import { getAzanState, toggleLiveAzan } from '@/src/utils/azanAudio'

const HOUR = 3_600_000
/** The admin's phone needs a moment to send the recording. */
const NOTE_READY_MS = 5000

/** A mosque's live announcement in the inbox: "Listen" while it is on, then the voice note until its time is up. */
export function AnnouncementNote({ item, onChanged }: { item: AppNotification; onChanged: () => Promise<void> }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t, digits } = useLanguage()
  const [busy, setBusy] = useState(false)
  const info = item.announcement!
  const live = useLiveSession(item.mosqueId ?? '')?.sessionId === info.sessionId
  const changedRef = useRef(onChanged)
  changedRef.current = onChanged

  const waiting = !live && !item.voiceNotePath
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => void changedRef.current(), NOTE_READY_MS)
    return () => clearTimeout(timer)
  }, [waiting])

  const run = async (work: () => Promise<unknown>, done: string) => {
    if (busy) return
    setBusy(true)
    try {
      await work()
      showToast(done)
      await changedRef.current()
    } catch (e) {
      showToast(e instanceof Error && e.message ? e.message : t('ann.fail'), 'cloud-offline-outline')
    } finally {
      setBusy(false)
    }
  }

  const listen = () => {
    const mosqueId = item.mosqueId
    if (!mosqueId) return
    const state = getAzanState()
    // The same call also stops, so leave one that is already playing alone.
    if (state.playing && state.mosqueId === mosqueId) return
    void toggleLiveAzan(mosqueId, `${mosqueId}-live`).catch((e) =>
      showToast(e instanceof Error && e.message ? e.message : t('mosque.liveFail'), 'cloud-offline-outline'),
    )
  }

  if (live) {
    return (
      <Pressable
        onPress={(event) => {
          event.stopPropagation?.()
          listen()
        }}
        accessibilityRole="button"
        style={({ pressed }) => [styles.listen, pressed && styles.pressed]}>
        <Ionicons name="radio" size={16} color="#FFFFFF" />
        <Text style={styles.listenText}>{t('ann.listen')}</Text>
      </Pressable>
    )
  }

  const left = Math.max(1, Math.ceil((new Date(info.expiresAt).getTime() - Date.now()) / HOUR))
  const goes = digits(left >= 48 ? t('ann.goesDays', { count: Math.ceil(left / 24) }) : t('ann.goesHours', { count: left }))

  return (
    <View>
      {item.voiceNotePath ? <VoiceNotePlayer source={item.voiceNotePath} /> : <Text style={styles.left}>{t('ann.waiting')}</Text>}
      <View style={styles.row}>
        <Text style={[styles.left, styles.grow]}>{info.saved ? `${t('ann.savedTag')} · ${goes}` : goes}</Text>
        {info.saved || !item.voiceNotePath ? null : (
          <Pressable
            disabled={busy}
            hitSlop={6}
            accessibilityRole="button"
            onPress={(event) => {
              event.stopPropagation?.()
              void run(() => saveHeardAnnouncement(info.sessionId), t('ann.saved'))
            }}
            style={({ pressed }) => [styles.small, (pressed || busy) && styles.pressed]}>
            <Ionicons name="bookmark-outline" size={14} color={paperColors(mode).ink} />
            <Text style={styles.smallText}>{t('ann.save')}</Text>
          </Pressable>
        )}
        <Pressable
          disabled={busy}
          hitSlop={6}
          accessibilityRole="button"
          onPress={(event) => {
            event.stopPropagation?.()
            void run(() => removeHeardAnnouncement(info.sessionId), t('ann.removed'))
          }}
          style={({ pressed }) => [styles.small, (pressed || busy) && styles.pressed]}>
          <Ionicons name="trash-outline" size={14} color={paperColors(mode).ink} />
          <Text style={styles.smallText}>{t('ann.remove')}</Text>
        </Pressable>
      </View>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    listen: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      minHeight: 44,
      marginTop: 8,
      borderRadius: 999,
      backgroundColor: '#C2321F',
    },
    listenText: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: '#FFFFFF' },
    pressed: { opacity: 0.7 },
    row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 10 },
    grow: { flex: 1, minWidth: 110 },
    left: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 17, color: paper.muted },
    small: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: paper.chip },
    smallText: { fontFamily: 'Figtree_700Bold', fontSize: 12.5, color: paper.ink },
  }
})
