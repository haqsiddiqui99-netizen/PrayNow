import { Ionicons } from '@expo/vector-icons'
import { useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { VoiceNotePlayer } from '@/src/components/VoiceNotePlayer'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import type { MosqueAnnouncementControl } from '@/src/hooks/useMosqueAnnouncement'
import { ANNOUNCEMENT_SECONDS } from '@/src/services/announcements'

const RED = '#C2321F'

/** The admin's second button under the azan: one minute live, then a voice note for those who missed it. */
export function MosqueAnnouncement({
  control,
  azanLive,
  listeners,
  now,
}: {
  control: MosqueAnnouncementControl
  azanLive: boolean
  listeners: number
  now: Date
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t, digits } = useLanguage()
  const [asking, setAsking] = useState(false)
  const { phase, secondsLeft, last, openUntil, note, error } = control
  const open = !azanLive && openUntil !== null && new Date(openUntil).getTime() > now.getTime()
  const paper = paperColors(mode)

  if (phase === 'live') {
    return (
      <View style={styles.liveBox}>
        <Text style={styles.liveTitle}>{t('ann.onAir')}</Text>
        <Text style={styles.clock} accessibilityRole="timer">
          {digits(`${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`)}
        </Text>
        <Text style={styles.sub}>{t('ann.stopsSelf')}</Text>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${(secondsLeft / ANNOUNCEMENT_SECONDS) * 100}%` }]} />
        </View>
        <Pressable
          onPress={() => void control.stop()}
          accessibilityRole="button"
          style={({ pressed }) => [styles.stop, pressed && styles.pressed]}>
          <Ionicons name="stop" size={16} color="#FFFFFF" />
          <Text style={styles.stopText}>{t('ann.stop')}</Text>
        </Pressable>
        <Text style={styles.sub}>{digits(t('ann.listening', { count: listeners }))}</Text>
      </View>
    )
  }

  const busy = phase !== 'idle'
  /** Always on screen, so admins know it exists; grey until an azan has ended. */
  const closed = !open && !busy

  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={() => void control.start()}
        disabled={busy || closed}
        accessibilityRole="button"
        accessibilityState={{ disabled: busy || closed, busy }}
        style={({ pressed }) => [styles.button, closed && styles.buttonClosed, pressed && styles.pressed]}>
        <View style={[styles.knob, closed && styles.knobClosed]}>
          {busy ? (
            <ActivityIndicator size="small" color={paper.accent} />
          ) : (
            <Ionicons name="megaphone-outline" size={18} color={closed ? paper.muted : paper.accent} />
          )}
        </View>
        <View style={styles.copy}>
          <Text style={[styles.title, closed && styles.textClosed]}>{phase === 'starting' ? t('ann.starting') : phase === 'saving' ? t('ann.sending') : t('ann.make')}</Text>
          {busy ? null : <Text style={[styles.titleSub, closed && styles.textClosed]}>{t(closed ? 'ann.closed' : 'ann.makeSub')}</Text>}
        </View>
      </Pressable>
      {open && !busy ? <Text style={styles.hint}>{t('ann.window')}</Text> : null}
      {note ? <Text style={styles.hint}>{note}</Text> : null}
      {error ? <Text style={styles.warn}>{error}</Text> : null}

      {last && !busy ? (
        <View style={styles.last}>
          <Text style={styles.lastTitle}>{t('ann.last')}</Text>
          {last.voiceNotePath ? (
            <VoiceNotePlayer key={last.sessionId} source={last.voiceNotePath} />
          ) : (
            <Text style={styles.hint}>{t('ann.noNote')}</Text>
          )}
          {asking ? (
            <View style={styles.ask}>
              <Text style={styles.askText}>{t('ann.deleteAsk')}</Text>
              <Pressable onPress={() => setAsking(false)} hitSlop={6} accessibilityRole="button" style={styles.small}>
                <Text style={styles.smallText}>{t('ann.keepIt')}</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setAsking(false)
                  void control.removeLast()
                }}
                hitSlop={6}
                accessibilityRole="button"
                style={[styles.small, styles.smallRed]}>
                <Text style={[styles.smallText, styles.smallTextRed]}>{t('ann.deleteYes')}</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable onPress={() => setAsking(true)} hitSlop={6} accessibilityRole="button" style={styles.deleteRow}>
              <Ionicons name="trash-outline" size={15} color={mode === 'dark' ? '#FFB4A8' : '#A32414'} />
              <Text style={styles.deleteText}>{t('ann.delete')}</Text>
            </Pressable>
          )}
        </View>
      ) : null}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const dark = mode === 'dark'
  return {
    wrap: { marginTop: 10 },
    button: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 58,
      paddingVertical: 8,
      paddingHorizontal: 10,
      borderRadius: 999,
      backgroundColor: paper.accent,
    },
    buttonClosed: { backgroundColor: paper.chip },
    knobClosed: { backgroundColor: paper.card },
    textClosed: { color: paper.muted },
    pressed: { opacity: 0.8 },
    knob: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.onAccent },
    copy: { flex: 1, minWidth: 0 },
    title: { fontFamily: 'Figtree_700Bold', fontSize: 15, lineHeight: 19, color: paper.onAccent },
    titleSub: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 17, color: paper.onAccent },
    hint: { fontFamily: 'Figtree_500Medium', fontSize: 12, lineHeight: 17, color: paper.muted, marginTop: 8 },
    warn: { fontFamily: 'Figtree_600SemiBold', fontSize: 13, lineHeight: 18, color: dark ? '#FFB4A8' : '#A32414', marginTop: 8 },
    liveBox: { alignItems: 'center', gap: 8, marginTop: 14, padding: 16, borderRadius: 18, backgroundColor: dark ? '#2C1C24' : '#FDF1EF' },
    liveTitle: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: dark ? '#FFB4A8' : '#A32414' },
    clock: { fontFamily: 'Figtree_800ExtraBold', fontSize: 38, lineHeight: 44, color: paper.ink, fontVariant: ['tabular-nums'] },
    sub: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 17, color: paper.muted },
    track: { alignSelf: 'stretch', height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: dark ? 'rgba(255,255,255,0.14)' : 'rgba(15,31,46,0.12)' },
    fill: { height: 6, borderRadius: 3, backgroundColor: RED },
    stop: {
      alignSelf: 'stretch',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      minHeight: 48,
      marginTop: 4,
      borderRadius: 999,
      backgroundColor: RED,
    },
    stopText: { fontFamily: 'Figtree_700Bold', fontSize: 15, color: '#FFFFFF' },
    last: { marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: paper.line },
    lastTitle: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.ink },
    deleteRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, marginTop: 10, paddingVertical: 4 },
    deleteText: { fontFamily: 'Figtree_600SemiBold', fontSize: 13, color: dark ? '#FFB4A8' : '#A32414' },
    ask: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 10 },
    askText: { flexGrow: 1, fontFamily: 'Figtree_600SemiBold', fontSize: 13, color: paper.ink },
    small: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: paper.chip },
    smallRed: { backgroundColor: RED },
    smallText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.ink },
    smallTextRed: { color: '#FFFFFF' },
  }
})
