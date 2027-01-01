import { Ionicons } from '@expo/vector-icons'
import * as Location from 'expo-location'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Modal, Platform, Pressable, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { MapCredit, TileMap, type MapView } from '@/src/components/TileMap'
import { getSupportedCities, normalizeCityToken, resolveCityByPincode, resolveSupportedCity } from '@/src/constants/cities'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { readMyPlace } from '@/src/services/mapLink'
import { MAX_ZOOM, MIN_ZOOM, placeFromText, placeText, type Place } from '@/src/utils/mapPin'

/** From here on single buildings can be told apart. */
const EXACT_ZOOM = 16
export const PLACE_ZOOM = 17
export const CITY_ZOOM = 12

/** The whole screen is a map with the pin fixed in the middle: the map moves, not the pin. */
export function PinMap({ start, cityName, onSet, onClose }: { start: MapView; cityName: string; onSet: (place: Place) => void; onClose: () => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const insets = useSafeAreaInsets()
  const { t, digits } = useLanguage()
  /** What the map was told to show, and where its middle is now. */
  const [view, setView] = useState(start)
  const [at, setAt] = useState(start)
  const [words, setWords] = useState('')
  const [busy, setBusy] = useState<'search' | 'me' | null>(null)
  const [note, setNote] = useState('')
  const [map, setMap] = useState<'wait' | 'ok' | 'failed'>('wait')

  const go = (next: MapView) => {
    setView(next)
    setAt(next)
    setNote('')
  }
  const moved = (next: MapView) => {
    setAt(next)
    setNote('')
    if (next.zoom !== view.zoom) setView(next)
  }
  const zoomBy = (step: number) => go({ ...at, zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, at.zoom + step)) })

  const findMe = async () => {
    setBusy('me')
    const place = await readMyPlace()
    setBusy(null)
    if (typeof place === 'string') setNote(t(place === 'denied' ? 'owner.locationDenied' : 'owner.locationFailed'))
    else go({ ...place, zoom: PLACE_ZOOM })
  }
  const search = async () => {
    const text = words.trim()
    if (!text || busy) return
    const typed = placeFromText(text)
    if (typed) return go({ ...typed, zoom: PLACE_ZOOM })
    setBusy('search')
    try {
      // Only phones can look up an area; the web has our cities and their PIN codes.
      if (Platform.OS !== 'web') {
        const inCity = /^\d+$/.test(text) || !cityName ? `${text}, India` : `${text}, ${cityName}, India`
        for (const words of [inCity, `${text}, India`]) {
          const [hit] = await Location.geocodeAsync(words).catch(() => [])
          if (hit) return go({ lat: hit.latitude, lng: hit.longitude, zoom: EXACT_ZOOM })
        }
      }
      const name = normalizeCityToken(text)
      const city = /^\d+$/.test(text) ? resolveCityByPincode(text) : getSupportedCities().find((c) => normalizeCityToken(c.name) === name) ?? resolveSupportedCity(text)
      if (city) go({ lat: city.lat, lng: city.lng, zoom: CITY_ZOOM })
      else setNote(t('place.notFound'))
    } finally {
      setBusy(null)
    }
  }
  const set = () => {
    // From far away a small slip of the finger is a whole street.
    if (at.zoom < EXACT_ZOOM) {
      go({ ...at, zoom: EXACT_ZOOM })
      return setNote(t('place.closer'))
    }
    onSet({ lat: at.lat, lng: at.lng })
  }

  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.page}>
        <TileMap view={view} onMove={moved} onLoad={() => setMap('ok')} onFail={() => setMap('failed')} style={styles.map} />
        <MapPinMark />
        <View style={[styles.top, { paddingTop: insets.top + 10 }]} pointerEvents="box-none">
          <View style={styles.search}>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.back')} style={styles.icon}>
              <Ionicons name="arrow-back" size={20} color={paper.ink} />
            </Pressable>
            <TextInput
              value={words}
              onChangeText={setWords}
              onSubmitEditing={() => void search()}
              placeholder={t('place.search')}
              placeholderTextColor={paper.muted}
              accessibilityLabel={t('place.search')}
              returnKeyType="search"
              autoCorrect={false}
              style={styles.input}
            />
            <Pressable onPress={() => void search()} disabled={busy !== null} accessibilityRole="button" accessibilityLabel={t('place.find')} style={styles.icon}>
              {busy === 'search' ? <ActivityIndicator color={paper.ink} /> : <Ionicons name="search" size={19} color={paper.ink} />}
            </Pressable>
          </View>
        </View>
        <View style={styles.low} pointerEvents="box-none">
          <View style={styles.tools} pointerEvents="box-none">
            <Pressable onPress={() => zoomBy(1)} accessibilityRole="button" accessibilityLabel={t('place.zoomIn')} style={styles.tool}>
              <Ionicons name="add" size={22} color={paper.ink} />
            </Pressable>
            <Pressable onPress={() => zoomBy(-1)} accessibilityRole="button" accessibilityLabel={t('place.zoomOut')} style={styles.tool}>
              <Ionicons name="remove" size={22} color={paper.ink} />
            </Pressable>
            <Pressable onPress={() => void findMe()} disabled={busy !== null} accessibilityRole="button" accessibilityLabel={t('addMosque.useCurrentLocation')} style={styles.tool}>
              {busy === 'me' ? <ActivityIndicator color={paper.ink} /> : <Ionicons name="locate" size={20} color={paper.ink} />}
            </Pressable>
          </View>
          <View style={styles.creditRow} pointerEvents="box-none">
            <MapCredit style={styles.credit} />
          </View>
          <View style={[styles.sheet, { paddingBottom: 16 + insets.bottom }]}>
            <Text style={styles.title}>{t('place.how')}</Text>
            <Text style={styles.sub}>{digits(`${placeText(at.lat)}, ${placeText(at.lng)}`)}</Text>
            {note || map === 'failed' ? (
              <Text style={styles.note} accessibilityLiveRegion="polite">
                {note || t('place.noMap')}
              </Text>
            ) : null}
            {/* Without a picture nobody can see what the pin is on. */}
            {map === 'failed' ? null : (
              <Pressable onPress={set} accessibilityRole="button" style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
                <Text style={styles.mainText}>{t('place.set')}</Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
    </Modal>
  )
}

/** Its tip is exactly in the middle. */
export function MapPinMark() {
  const styles = useStyles()
  return (
    <View style={styles.pinLayer} pointerEvents="none">
      <View style={styles.pin}>
        <Ionicons name="location" size={44} color="#B3261A" />
      </View>
      <View style={styles.dot} />
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  return {
    page: { flex: 1, backgroundColor: paper.page },
    map: { flex: 1 },
    pinLayer: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
    // The icon's tip is a little above its lower edge.
    pin: { position: 'absolute', height: 44, top: '50%', marginTop: -41 },
    dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: '#0F1F2E' },
    top: { position: 'absolute', left: 12, right: 12, top: 0, alignItems: 'center' },
    search: { flexDirection: 'row', alignItems: 'center', width: '100%', maxWidth: 560, borderRadius: 999, borderWidth: 1, borderColor: paper.line, backgroundColor: paper.card, paddingHorizontal: 4 },
    icon: { width: 44, height: 46, alignItems: 'center', justifyContent: 'center' },
    input: { ...med, flex: 1, minWidth: 0, height: 46, fontSize: 14.5, color: paper.ink, paddingVertical: 0 },
    low: { position: 'absolute', left: 0, right: 0, bottom: 0 },
    tools: { alignItems: 'flex-end', gap: 8, paddingRight: 12, marginBottom: 8 },
    tool: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: paper.line, backgroundColor: paper.card },
    creditRow: { alignItems: 'flex-end' },
    credit: { position: 'relative' },
    sheet: { padding: 18, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: paper.card },
    title: { fontFamily: 'Figtree_700Bold', fontSize: 15.5, lineHeight: 21, color: paper.ink },
    sub: { ...med, fontSize: 13, lineHeight: 19, color: paper.muted, marginTop: 2 },
    note: { ...med, fontSize: 13.5, lineHeight: 19, color: mode === 'dark' ? '#FF9A8F' : '#8C1D18', marginTop: 8 },
    main: { minHeight: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.ink, marginTop: 14 },
    mainText: { fontFamily: 'Figtree_700Bold', fontSize: 15, color: paper.onInk },
    pressed: { opacity: 0.8 },
  }
})
