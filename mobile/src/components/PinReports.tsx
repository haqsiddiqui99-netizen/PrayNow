import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { Linking, Pressable, Text, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { decidePin, fetchPins, type PinReport } from '@/src/services/mosquePins'
import { confirmAction } from '@/src/utils/confirm'
import { shortDate } from '@/src/utils/timeAgo'

const failText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.')
const far = (m: number) => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`)

/** For the app owner: places people sent from a mosque's gate. Nothing shows when none is waiting. */
export function PinReports() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const [pins, setPins] = useState<PinReport[]>([])
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      setPins(await fetchPins())
      setError('')
    } catch (e) {
      setError(failText(e))
    }
  }, [])
  useFocusEffect(
    useCallback(() => {
      void load()
    }, [load]),
  )

  const decide = async (pin: PinReport, move: boolean) => {
    const sure = await confirmAction(
      move ? 'Move the pin?' : 'Keep the old pin?',
      move
        ? `${pin.mosqueName} moves ${far(pin.awayM)} on the map, and Directions will lead there.`
        : `The place sent for ${pin.mosqueName} is deleted.`,
      move ? 'Move pin' : 'Keep old',
    )
    if (!sure) return
    setBusyId(pin.id)
    setError('')
    try {
      await decidePin(pin.id, move)
      await load()
    } catch (e) {
      await load()
      setError(failText(e))
    } finally {
      setBusyId(null)
    }
  }
  // Google Maps draws a way from the old pin to the new place, so both are on one map.
  const openMap = (pin: PinReport) =>
    void Linking.openURL(
      `https://www.google.com/maps/dir/?api=1&origin=${pin.oldLat},${pin.oldLng}&destination=${pin.lat},${pin.lng}&travelmode=walking`,
    ).catch(() => setError('Could not open the map.'))

  if (!pins.length && !error) return null
  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>Map pins</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {pins.map((pin) => (
        <View key={pin.id} style={[styles.card, busyId === pin.id && styles.dim]}>
          <Text style={styles.name}>{pin.mosqueName}</Text>
          {pin.area ? <Text style={styles.meta}>{pin.area}</Text> : null}
          <Text style={styles.away}>{`New place is ${far(pin.awayM)} from the old pin`}</Text>
          <Text style={styles.meta}>
            {[`${pin.by || 'Someone'}${pin.byAdmin ? ' (mosque admin)' : ''}`, shortDate(pin.createdAt), `GPS within ${pin.accuracyM} m`].join(' · ')}
          </Text>
          <View style={styles.actions}>
            <Pressable onPress={() => void decide(pin, true)} disabled={busyId !== null} accessibilityRole="button" style={[styles.btn, styles.main]}>
              <Text style={[styles.btnText, styles.mainText]}>Move pin</Text>
            </Pressable>
            <Pressable onPress={() => void decide(pin, false)} disabled={busyId !== null} accessibilityRole="button" style={styles.btn}>
              <Text style={styles.btnText}>Keep old</Text>
            </Pressable>
            <Pressable onPress={() => openMap(pin)} accessibilityRole="link" style={styles.btn}>
              <Ionicons name="map-outline" size={16} color={paper.ink} />
              <Text style={styles.btnText}>See old and new</Text>
            </Pressable>
          </View>
        </View>
      ))}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    wrap: { marginBottom: 18 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 21, lineHeight: 27, color: paper.ink, marginBottom: 8 },
    error: { ...med, fontSize: 13.5, lineHeight: 19, color: mode === 'dark' ? '#FF9A8F' : '#8C1D18', marginBottom: 8 },
    card: { backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 20, padding: 16, marginBottom: 10 },
    name: { ...bold, fontSize: 16, color: paper.ink },
    meta: { ...med, fontSize: 13.5, lineHeight: 19, color: paper.muted, marginTop: 3 },
    away: { ...bold, fontSize: 14, lineHeight: 20, color: paper.ink, marginTop: 6 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
    btn: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 42, paddingHorizontal: 16, borderRadius: 999, backgroundColor: paper.chip },
    btnText: { ...bold, fontSize: 13.5, color: paper.ink },
    main: { backgroundColor: paper.ink },
    mainText: { color: paper.onInk },
    dim: { opacity: 0.5 },
  }
})
