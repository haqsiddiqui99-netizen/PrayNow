import { Ionicons } from '@expo/vector-icons'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Linking, Pressable, Text, TextInput, View } from 'react-native'
import { CITY_ZOOM, MapPinMark, PinMap, PLACE_ZOOM } from '@/src/components/PinMap'
import { MapCredit, TileMap, type MapView } from '@/src/components/TileMap'
import type { SupportedCity } from '@/src/constants/cities'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { useLocation } from '@/src/context/LocationContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { readMyPlace, readPasted } from '@/src/services/mapLink'
import { haversineKm } from '@/src/utils/geo'
import { placeText, typedPlace, type Place } from '@/src/utils/mapPin'

/** Farther from the middle of its city than this, a pin is most likely a mistake. */
const FAR_KM = 50
/** While numbers are typed, the map waits for a pause. */
const TYPING_MS = 700

/** How far a place is from the city it should be in, when that is too far to be right. */
export function farFrom(place: Place | null, city: SupportedCity | null): number | null {
  const km = place && city ? haversineKm(place.lat, place.lng, city.lat, city.lng) : 0
  return km > FAR_KM ? Math.round(km) : null
}

/** Where a mosque is: on a small map, from the phone's own place, as numbers or from a Google Maps link. All set the same place. */
export function MosquePlaceField({
  lat,
  lng,
  onChange,
  city,
  showGoogle,
}: {
  lat: string
  lng: string
  onChange: (lat: string, lng: string) => void
  /** The city the mosque is in, to start the map there and to notice a pin far away. */
  city: SupportedCity | null
  /** A button that opens the place in Google Maps, to compare. */
  showGoogle?: boolean
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t, digits } = useLanguage()
  const { location } = useLocation()
  const [open, setOpen] = useState<MapView | null>(null)
  const [locating, setLocating] = useState(false)
  const [link, setLink] = useState('')
  const [reading, setReading] = useState(false)
  const [note, setNote] = useState('')
  const [noMap, setNoMap] = useState(false)
  const place = typedPlace(lat, lng)
  const far = farFrom(place, city)

  // The small map follows, but not every digit.
  const [shown, setShown] = useState<MapView | null>(null)
  const [placeLat, placeLng] = [place?.lat, place?.lng]
  const jump = useRef(true)
  useEffect(() => {
    if (placeLat === undefined || placeLng === undefined) return setShown(null)
    const timer = setTimeout(() => setShown({ lat: placeLat, lng: placeLng, zoom: PLACE_ZOOM }), jump.current ? 0 : TYPING_MS)
    jump.current = false
    return () => clearTimeout(timer)
  }, [placeLat, placeLng])

  const put = (next: Place) => {
    jump.current = true
    setNote('')
    onChange(placeText(next.lat), placeText(next.lng))
  }
  const type = (nextLat: string, nextLng: string) => {
    setNote('')
    onChange(nextLat, nextLng)
  }
  const start = useMemo(
    (): MapView =>
      place
        ? { ...place, zoom: PLACE_ZOOM }
        : location.isLive && farFrom(location, city) === null
          ? { lat: location.lat, lng: location.lng, zoom: PLACE_ZOOM }
          : { lat: city?.lat ?? location.lat, lng: city?.lng ?? location.lng, zoom: CITY_ZOOM },
    [place, location, city],
  )

  const findMe = async () => {
    setLocating(true)
    const mine = await readMyPlace()
    setLocating(false)
    if (typeof mine === 'string') setNote(t(mine === 'denied' ? 'owner.locationDenied' : 'owner.locationFailed'))
    else put(mine)
  }
  const reads = useRef(0)
  const paste = async (text: string) => {
    setLink(text)
    setNote('')
    const run = ++reads.current
    // Typing one letter at a time is not a link yet.
    if (text.trim().length < 8) return setReading(false)
    setReading(true)
    await new Promise((resolve) => setTimeout(resolve, TYPING_MS))
    if (run !== reads.current) return
    try {
      const found = await readPasted(text)
      if (run !== reads.current) return
      if (!found) return
      setLink('')
      if (found.sure) put(found.place)
      // Only a name was in the link: the person checks it on the map first.
      else setOpen({ ...found.place, zoom: PLACE_ZOOM })
    } catch (e) {
      if (run === reads.current) setNote((e instanceof Error && e.message) || t('place.linkEmpty'))
    } finally {
      if (run === reads.current) setReading(false)
    }
  }

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{t('place.title')}</Text>
      <Pressable onPress={() => setOpen(start)} accessibilityRole="button" accessibilityLabel={t(place ? 'place.move' : 'place.pin')} style={styles.map}>
        {shown && !noMap ? (
          <>
            <View pointerEvents="none" style={styles.fill}>
              <TileMap view={shown} onFail={() => setNoMap(true)} style={styles.fill} />
              <MapPinMark />
            </View>
            <MapCredit />
          </>
        ) : (
          <View style={styles.empty}>
            <Ionicons name={place ? 'location' : 'map-outline'} size={28} color={place ? '#B3261A' : paper.muted} />
            <Text style={styles.emptyText}>{place ? digits(`${placeText(place.lat)}, ${placeText(place.lng)}`) : t('place.none')}</Text>
          </View>
        )}
      </Pressable>
      {far !== null && city ? <Text style={styles.warn}>{digits(t('place.far', { km: far, city: city.name }))}</Text> : null}
      <View style={styles.pair}>
        <Pressable onPress={() => void findMe()} disabled={locating} accessibilityRole="button" style={styles.btn}>
          {locating ? <ActivityIndicator size="small" color={paper.ink} /> : <Ionicons name="locate" size={17} color={paper.ink} />}
          <Text style={styles.btnText}>{t('place.mine')}</Text>
        </Pressable>
        <Pressable onPress={() => setOpen(start)} accessibilityRole="button" style={[styles.btn, styles.main]}>
          <Ionicons name="location-outline" size={17} color={paper.onInk} />
          <Text style={[styles.btnText, styles.mainText]}>{t(place ? 'place.move' : 'place.pin')}</Text>
        </Pressable>
      </View>
      {showGoogle && place ? (
        <Pressable
          onPress={() => void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lng}`).catch(() => {})}
          accessibilityRole="link"
          style={styles.google}>
          <Ionicons name="open-outline" size={15} color={paper.muted} />
          <Text style={styles.googleText}>{t('owner.openInMaps')}</Text>
        </Pressable>
      ) : null}
      <View style={[styles.pair, styles.fields]}>
        {(
          [
            ['owner.lat', lat, (v: string) => type(v, lng), '28.613900'],
            ['owner.lng', lng, (v: string) => type(lat, v), '77.209000'],
          ] as const
        ).map(([key, value, change, example]) => (
          <View key={key} style={styles.half}>
            <Text style={styles.label}>{t(key)}</Text>
            <TextInput
              value={value}
              onChangeText={change}
              keyboardType="numbers-and-punctuation"
              placeholder={example}
              placeholderTextColor={paper.faint}
              accessibilityLabel={t(key)}
              style={styles.input}
            />
          </View>
        ))}
      </View>
      <Text style={styles.label}>{t('place.link')}</Text>
      <View>
        <TextInput
          value={link}
          onChangeText={(text) => void paste(text)}
          placeholder="https://maps.app.goo.gl/…"
          placeholderTextColor={paper.faint}
          accessibilityLabel={t('place.link')}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          style={styles.input}
        />
        {reading ? <ActivityIndicator size="small" color={paper.ink} style={styles.busy} /> : null}
      </View>
      {note ? (
        <Text style={styles.warn} accessibilityLiveRegion="polite">
          {note}
        </Text>
      ) : null}
      {open ? (
        <PinMap
          start={open}
          cityName={city?.name ?? ''}
          onClose={() => setOpen(null)}
          onSet={(next) => {
            setOpen(null)
            setNoMap(false)
            put(next)
          }}
        />
      ) : null}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const dark = mode === 'dark'
  return {
    wrap: { marginBottom: 12 },
    label: { fontFamily: 'Figtree_600SemiBold', fontSize: 12.5, color: paper.ink, marginBottom: 5, marginHorizontal: 4 },
    map: { height: 170, borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: paper.line, backgroundColor: paper.chip },
    fill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
    empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 20 },
    emptyText: { fontFamily: 'Figtree_500Medium', fontSize: 13.5, lineHeight: 19, color: paper.muted, textAlign: 'center' },
    warn: { fontFamily: 'Figtree_500Medium', fontSize: 13, lineHeight: 18, color: dark ? '#FF9A8F' : '#8C1D18', marginTop: 8, marginHorizontal: 4 },
    pair: { flexDirection: 'row', gap: 8, marginTop: 10 },
    btn: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 10, borderRadius: 999, backgroundColor: paper.chip },
    btnText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.ink, flexShrink: 1, textAlign: 'center' },
    main: { backgroundColor: paper.ink },
    mainText: { color: paper.onInk },
    google: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, minHeight: 40, marginTop: 2, marginBottom: -6 },
    googleText: { fontFamily: 'Figtree_700Bold', fontSize: 12.5, color: paper.muted },
    fields: { marginTop: 14, marginBottom: 10 },
    half: { flex: 1, minWidth: 0 },
    input: {
      borderWidth: 1,
      borderColor: paper.line,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 11,
      backgroundColor: dark ? '#0F152A' : '#F7F5F1',
      color: paper.ink,
      fontFamily: 'Figtree_500Medium',
      fontSize: 14,
    },
    busy: { position: 'absolute', right: 14, top: 12 },
  }
})
