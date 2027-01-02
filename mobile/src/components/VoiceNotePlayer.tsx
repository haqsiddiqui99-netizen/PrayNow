import { Ionicons } from '@expo/vector-icons'
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio'
import { useEffect, useRef, useState } from 'react'
import { Platform, Pressable, Text, View } from 'react-native'
import { getApiBaseUrl } from '@/src/config/api'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { getStoredToken } from '@/src/services/authStorage'

function formatSeconds(value: number) {
  const total = Math.max(0, Math.round(value || 0))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** Plays a mosque voice note. `source` is an API path or a local recording uri. */
export function VoiceNotePlayer({ source, tone = 'light', headers }: { source: string; tone?: 'light' | 'dark'; headers?: Record<string, string> }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const uri = source.startsWith('/') ? `${getApiBaseUrl()}${source}` : source
  const player = useAudioPlayer(headers ? { uri, headers } : { uri })
  const status = useAudioPlayerStatus(player)
  const playing = status.playing
  const duration = Number.isFinite(status.duration) ? status.duration : 0
  const finished = useRef(false)
  useEffect(() => {
    if (status.didJustFinish) finished.current = true
  }, [status.didJustFinish])
  const progress = duration > 0 ? Math.min(1, status.currentTime / duration) : 0

  const toggle = async () => {
    if (playing) {
      player.pause()
      return
    }
    await setAudioModeAsync({ playsInSilentMode: true }).catch(() => {})
    if (finished.current || (duration > 0 && status.currentTime >= duration - 0.2)) await player.seekTo(0).catch(() => {})
    finished.current = false
    player.play()
  }

  return (
    <Pressable
      style={[styles.wrap, tone === 'dark' && styles.wrapDark]}
      onPress={(event) => {
        event.stopPropagation?.()
        void toggle()
      }}
      accessibilityRole="button"
      accessibilityLabel={playing ? 'Pause voice note' : 'Play voice note'}>
      <View style={styles.knob}>
        <Ionicons name={playing ? 'pause' : 'play'} size={16} color={mode === 'dark' ? '#0F1F2E' : '#FFFFFF'} style={playing ? undefined : { marginLeft: 2 }} />
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${progress * 100}%` }]} />
      </View>
      <Text style={styles.time}>{formatSeconds(playing ? status.currentTime : duration)}</Text>
    </Pressable>
  )
}

/** A voice note that only some people may hear: it is asked for with the person's sign-in. */
export function PrivateVoicePlayer({ source }: { source: string }) {
  const [ready, setReady] = useState<{ source: string; headers?: Record<string, string> } | null>(null)
  useEffect(() => {
    let alive = true
    let local = ''
    const open = async () => {
      const token = await getStoredToken().catch(() => null)
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {}
      if (Platform.OS !== 'web') return alive ? setReady({ source, headers }) : undefined
      // A browser's player cannot send the sign-in, so the recording is fetched first.
      const res = await fetch(`${getApiBaseUrl()}${source}`, { headers })
      if (!res.ok) return
      const blob = await res.blob()
      if (!alive) return
      local = URL.createObjectURL(blob)
      setReady({ source: local })
    }
    void open().catch(() => {})
    return () => {
      alive = false
      if (local) URL.revokeObjectURL(local)
    }
  }, [source])
  return ready ? <VoiceNotePlayer source={ready.source} headers={ready.headers} /> : null
}

const useStyles = makeStyles(({ mode }) => ({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
    paddingLeft: 6,
    paddingRight: 12,
    borderRadius: 999,
    backgroundColor: mode === 'dark' ? '#1E2745' : '#EEF1F6',
    marginTop: 8,
  },
  wrapDark: { backgroundColor: 'rgba(255,255,255,0.12)' },
  knob: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: mode === 'dark' ? '#EEF1FA' : '#0F1F2E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  track: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: mode === 'dark' ? 'rgba(255,255,255,0.14)' : 'rgba(15,31,46,0.15)',
    overflow: 'hidden',
  },
  fill: { height: 4, backgroundColor: mode === 'dark' ? '#EEF1FA' : '#0F1F2E' },
  time: { fontFamily: 'Figtree_600SemiBold', fontSize: 12, color: mode === 'dark' ? '#BDC7E3' : '#1B5E52' },
}))
