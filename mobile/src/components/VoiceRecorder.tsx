import { Ionicons } from '@expo/vector-icons'
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { PrivateVoicePlayer, VoiceNotePlayer } from '@/src/components/VoiceNotePlayer'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'

const MAX_MS = 2 * 60_000
const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`

/** Records up to two minutes, and lets it be heard or removed. `uri` is the recording, or one saved before. */
export function VoiceRecorder({ uri, onChange, onBusy }: { uri: string | null; onChange: (uri: string | null) => void; onBusy: (recording: boolean) => void }) {
  const styles = useStyles()
  const paper = paperColors(useTheme().mode)
  const { t, digits } = useLanguage()
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY)
  const [recording, setRecording] = useState(false)
  const [ms, setMs] = useState(0)
  const [error, setError] = useState('')
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)
  const starting = useRef(false)

  const stopClock = useCallback(() => {
    if (timer.current) clearInterval(timer.current)
    timer.current = null
  }, [])
  // The recorder itself is let go when this closes; the speaker has to come back too.
  useEffect(
    () => () => {
      if (!timer.current) return
      stopClock()
      void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {})
    },
    [stopClock],
  )

  const stop = async () => {
    stopClock()
    setRecording(false)
    try {
      if (recorder.isRecording || recorder.getStatus().isRecording) await recorder.stop()
      onChange(recorder.uri ?? null)
    } catch {
      setError(t('admin.recordFail'))
    } finally {
      onBusy(false)
      void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {})
    }
  }
  const start = async () => {
    if (starting.current) return
    starting.current = true
    setError('')
    try {
      const permission = await requestRecordingPermissionsAsync()
      if (!permission.granted) return setError(t('admin.micAllow'))
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
      await recorder.prepareToRecordAsync()
      recorder.record()
      onBusy(true)
      setRecording(true)
      setMs(0)
      const began = Date.now()
      timer.current = setInterval(() => {
        const gone = Date.now() - began
        setMs(gone)
        if (gone >= MAX_MS) void stop()
      }, 250)
    } catch {
      setError(t('admin.micFail'))
    } finally {
      starting.current = false
    }
  }

  return (
    <View style={styles.box}>
      {recording ? (
        <Pressable onPress={() => void stop()} accessibilityRole="button" style={[styles.row, styles.live]}>
          <View style={styles.dot} />
          <Text style={[styles.text, styles.liveText]}>{t('admin.recording', { time: digits(clock(ms)) })}</Text>
          <Text style={styles.liveText}>{t('admin.tapStop')}</Text>
        </Pressable>
      ) : uri ? (
        <View style={styles.preview}>
          <View style={styles.grow}>
            {uri.startsWith('/api/') ? <PrivateVoicePlayer key={uri} source={uri} /> : <VoiceNotePlayer key={uri} source={uri} />}
          </View>
          <Pressable onPress={() => onChange(null)} accessibilityRole="button" accessibilityLabel={t('admin.removeVoice')} style={styles.remove}>
            <Ionicons name="trash-outline" size={18} color={styles.liveText.color} />
          </Pressable>
        </View>
      ) : (
        <Pressable onPress={() => void start()} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
          <Ionicons name="mic-outline" size={19} color={paper.ink} />
          <Text style={styles.text}>{t('imam.record')}</Text>
          <Text style={styles.hint}>{t('admin.voiceHint')}</Text>
        </Pressable>
      )}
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
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  const red = dark ? '#FF9A8F' : '#8C1D18'
  return {
    box: { marginTop: 10 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, borderRadius: 999, paddingHorizontal: 16, backgroundColor: paper.chip },
    text: { ...bold, flex: 1, fontSize: 14, color: paper.ink },
    hint: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, color: paper.muted },
    live: { backgroundColor: dark ? '#3A2422' : '#FDECEA' },
    liveText: { ...bold, fontSize: 14, color: red },
    dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#E5402F' },
    preview: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    grow: { flex: 1, minWidth: 0 },
    remove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    pressed: { opacity: 0.7 },
    error: { fontFamily: 'Figtree_500Medium', fontSize: 13, lineHeight: 18, color: red, marginTop: 6 },
  }
})
