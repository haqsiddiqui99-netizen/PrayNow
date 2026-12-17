import { Ionicons } from '@expo/vector-icons'
import { useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { getSupportedCities, type SupportedCity } from '@/src/constants/cities'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import type { LocationResult } from '@/src/context/LocationContext'
import type { SavedLocation } from '@/src/services/savedLocations'
import { stateOf, UNKNOWN_STATE } from '@/src/utils/mosqueGroups'
import { scriptTextStyle } from '@/src/utils/scriptText'

export function CityPickerSheet({
  visible,
  selectedLocationId,
  selectedCityName,
  savedLocations,
  cities,
  onSelectCity,
  onSelectSavedLocation,
  onRemoveSavedLocation,
  onSearchAddress,
  onUseCurrentLocation,
  onClose,
  searching = false,
}: {
  visible: boolean
  selectedLocationId?: string | null
  selectedCityName?: string | null
  savedLocations: SavedLocation[]
  cities?: SupportedCity[]
  onSelectCity: (city: SupportedCity) => Promise<void>
  onSelectSavedLocation: (location: SavedLocation) => Promise<void>
  onRemoveSavedLocation: (id: string) => Promise<void>
  onSearchAddress: (query: string) => Promise<LocationResult>
  onUseCurrentLocation: () => Promise<LocationResult>
  onClose: () => void
  searching?: boolean
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const dark = mode === 'dark'
  const insets = useSafeAreaInsets()
  const { t, language, placeName } = useLanguage()
  const [query, setQuery] = useState('')
  const [focused, setFocused] = useState(false)
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState('')
  /** A place we looked up and do not cover; empty when GPS gave no name. */
  const [uncovered, setUncovered] = useState<string | null>(null)

  const clearNotices = () => {
    setError('')
    setUncovered(null)
  }

  useEffect(() => {
    if (!visible) {
      setQuery('')
      setError('')
      setUncovered(null)
      setEditing(false)
      setFocused(false)
    }
  }, [visible])

  const allCities = useMemo(() => {
    const list = cities?.length ? cities : getSupportedCities()
    return [...list].sort((a, b) => a.name.localeCompare(b.name))
    // Read the list again on opening: it may have arrived from the server since.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cities, visible])

  const needle = query.trim().toLowerCase()

  const shownCities = useMemo(() => {
    if (!needle) return allCities
    const digits = needle.replace(/\D/g, '')
    return allCities.filter(
      (city) =>
        city.name.toLowerCase().includes(needle) ||
        placeName(city.name).toLowerCase().includes(needle) ||
        (needle.length >= 3 &&
          [stateOf(city.name), placeName(stateOf(city.name))].some((state) => state.toLowerCase().includes(needle))) ||
        city.aliases.some((alias) => alias.includes(needle)) ||
        (digits.length >= 3 &&
          ((city.pinCodes || []).some((p) => p.includes(digits)) ||
            (city.pinPrefixes || []).some((p) => digits.startsWith(p) || p.startsWith(digits)))),
    )
  }, [allCities, needle, placeName])

  // The city in use is on the card above, so it is left out here and cannot be removed by mistake.
  const recents = useMemo(
    () =>
      savedLocations.filter(
        (item) =>
          item.id !== selectedLocationId &&
          (!needle ||
            [item.city, placeName(item.city), item.region, item.label].some((text) => text.toLowerCase().includes(needle))),
      ),
    [savedLocations, selectedLocationId, needle, placeName],
  )

  /** The city alone, or the fuller label when two saved places share a city. */
  const recentName = (item: SavedLocation) =>
    savedLocations.filter((other) => other.city === item.city).length > 1 ? item.label : placeName(item.city)

  const showResult = (result: LocationResult, failText: string) => {
    if (result.status === 'ok') onClose()
    else if (result.status === 'uncovered') setUncovered(result.place)
    else setError(failText)
  }

  const submitSearch = async () => {
    const trimmed = query.trim()
    if (!trimmed) return
    // A state name such as "Maharashtra" is already answered by the rows on screen.
    const named = shownCities.some((city) => city.name.toLowerCase() === needle)
    if (shownCities.length > 1 && !named && !/\d/.test(trimmed)) return
    if (shownCities.length === 1) {
      await onSelectCity(shownCities[0])
      onClose()
      return
    }
    clearNotices()
    showResult(await onSearchAddress(trimmed), t('loc.notFound'))
  }

  const locateMe = async () => {
    clearNotices()
    showResult(await onUseCurrentLocation(), t('loc.gpsFail'))
  }

  const selectedName = (selectedCityName || '').trim()
  const noMatch = shownCities.length === 0 && recents.length === 0
  // One or two letters are too little to say that we are not there.
  const soonPlace = uncovered ?? (noMatch && needle.length >= 3 ? query.trim() : null)
  // With the message, offer every city instead of an empty list.
  const tiles = soonPlace !== null ? allCities : shownCities
  // Phones can look up an area such as "Andheri"; the web has no geocoder.
  const canLookUp = Platform.OS !== 'web' && uncovered === null

  const isSelected = (city: SupportedCity) => selectedName.toLowerCase() === city.name.toLowerCase()

  // The state in use first, then A to Z, with cities whose state we do not know at the end.
  const byState = new Map<string, SupportedCity[]>()
  for (const city of tiles) {
    const state = stateOf(city.name)
    byState.set(state, [...(byState.get(state) ?? []), city])
  }
  const rank = (row: { state: string; cities: SupportedCity[] }) =>
    row.cities.some(isSelected) ? 0 : row.state === UNKNOWN_STATE ? 2 : 1
  const stateRows = [...byState]
    .map(([state, inState]) => ({ state, cities: inState }))
    .sort((a, b) => rank(a) - rank(b) || a.state.localeCompare(b.state))

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={[styles.sheet, { paddingBottom: insets.bottom }]} onPress={() => {}}>
          <View style={styles.handle} />

          <View style={styles.header}>
            <Text style={[styles.title, scriptTextStyle(24, language)]} numberOfLines={1}>
              {t('loc.title')}
            </Text>
            <Pressable
              style={({ pressed }) => [styles.close, pressed && styles.pressed]}
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t('common.close')}>
              <Ionicons name="close" size={20} color={paper.ink} />
            </Pressable>
          </View>

          <View style={[styles.search, focused && styles.searchFocused]}>
            <Ionicons name="search" size={17} color={focused ? paper.ink : paper.muted} />
            <TextInput
              style={styles.searchInput}
              placeholder={t('loc.searchPh')}
              placeholderTextColor={paper.faint}
              value={query}
              onChangeText={(text) => {
                setQuery(text)
                clearNotices()
              }}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              returnKeyType="search"
              onSubmitEditing={() => void submitSearch()}
              autoCorrect={false}
              editable={!searching}
              accessibilityLabel={t('loc.searchPh')}
            />
            {query.length > 0 ? (
              <Pressable
                onPress={() => {
                  setQuery('')
                  clearNotices()
                }}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={t('common.clearSearch')}>
                <Ionicons name="close-circle" size={18} color={paper.muted} />
              </Pressable>
            ) : null}
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            {error ? (
              <View style={styles.error}>
                <Ionicons name="alert-circle-outline" size={17} color={styles.errorText.color} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            {soonPlace !== null ? (
              <View style={styles.soon} accessibilityLiveRegion="polite">
                <View style={styles.soonIcon}>
                  <Ionicons name="time-outline" size={22} color={paper.ink} />
                </View>
                <Text style={[styles.soonTitle, scriptTextStyle(19, language)]}>
                  {soonPlace ? t('loc.soonTitle', { place: soonPlace }) : t('loc.soonTitleHere')}
                </Text>
                <Text style={styles.emptyText}>{t('loc.soonBody')}</Text>
                {canLookUp ? (
                  <Pressable
                    style={({ pressed }) => [styles.lookUp, pressed && styles.pressed]}
                    onPress={() => void submitSearch()}
                    disabled={searching}
                    accessibilityRole="button">
                    {searching ? (
                      <ActivityIndicator size="small" color={paper.onInk} />
                    ) : (
                      <Ionicons name="search" size={15} color={paper.onInk} />
                    )}
                    <Text style={styles.lookUpText} numberOfLines={1}>{t('loc.lookUp')}</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {!needle ? (
              <View style={styles.current}>
                <View style={styles.currentIcon}>
                  <Ionicons name="location" size={19} color={dark ? paper.accent : paper.onHero} />
                </View>
                <View style={styles.currentText}>
                  <Text style={styles.currentLabel} numberOfLines={1}>{t('loc.yourCity')}</Text>
                  <Text style={[styles.currentCity, scriptTextStyle(18, language)]} numberOfLines={1}>
                    {selectedName ? placeName(selectedName) : '—'}
                  </Text>
                </View>
                <Pressable
                  style={({ pressed }) => [styles.locate, pressed && styles.pressed]}
                  onPress={() => void locateMe()}
                  disabled={searching}
                  accessibilityRole="button"
                  accessibilityLabel={t('loc.useCurrent')}>
                  {searching ? (
                    <ActivityIndicator size="small" color={paper.ink} />
                  ) : (
                    <Ionicons name="locate" size={16} color={paper.ink} />
                  )}
                  <Text style={styles.locateText}>{t('loc.locateMe')}</Text>
                </Pressable>
              </View>
            ) : null}

            {recents.length > 0 ? (
              <>
                <View style={styles.sectionRow}>
                  <Text style={styles.section}>{t('loc.recent')}</Text>
                  <Pressable onPress={() => setEditing((v) => !v)} hitSlop={10} accessibilityRole="button">
                    <Text style={styles.edit}>{t(editing ? 'loc.done' : 'loc.edit')}</Text>
                  </Pressable>
                </View>
                <View style={styles.chips}>
                  {recents.map((item) => {
                    const name = recentName(item)
                    return (
                      <Pressable
                        key={item.id}
                        style={({ pressed }) => [styles.chip, editing && styles.chipEditing, pressed && styles.pressed]}
                        onPress={() => {
                          if (editing) {
                            void onRemoveSavedLocation(item.id)
                            return
                          }
                          void onSelectSavedLocation(item).then(onClose)
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={editing ? t('loc.remove', { name }) : name}>
                        <Text style={styles.chipText} numberOfLines={1}>{name}</Text>
                        {editing ? <Ionicons name="close" size={15} color={styles.errorText.color} /> : null}
                      </Pressable>
                    )
                  })}
                </View>
              </>
            ) : null}

            {tiles.length > 0 ? (
              <>
                <View style={styles.sectionRow}>
                  <Text style={styles.section}>{t('loc.cities')}</Text>
                </View>
                <View style={styles.states}>
                  {stateRows.map(({ state, cities: inState }, index) => (
                    <View key={state} style={[styles.stateRow, index > 0 && styles.stateRowLine]}>
                      <Text style={styles.stateName}>
                        {state === UNKNOWN_STATE ? t('loc.otherState') : placeName(state)}
                      </Text>
                      <View style={styles.stateCities}>
                        {inState.map((city) => {
                          const active = isSelected(city)
                          return (
                            <Pressable
                              key={city.id}
                              style={({ pressed }) => [styles.city, active && styles.cityOn, pressed && styles.pressed]}
                              onPress={() => void onSelectCity(city).then(onClose)}
                              accessibilityRole="button"
                              aria-selected={active}>
                              <Text style={[styles.cityText, active && styles.cityTextOn]} numberOfLines={1}>
                                {placeName(city.name)}
                              </Text>
                            </Pressable>
                          )
                        })}
                      </View>
                    </View>
                  ))}
                </View>
              </>
            ) : recents.length === 0 ? (
              <View style={styles.empty}>
                <Text style={styles.emptyTitle}>{t('loc.noCities')}</Text>
                <Text style={styles.emptyText}>{t('loc.tryAnother')}</Text>
              </View>
            ) : null}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const dark = mode === 'dark'
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  const med = { fontFamily: 'Figtree_500Medium' } as const
  return {
    backdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.45)', justifyContent: 'flex-end' },
    // A fixed height, so the sheet does not jump while the list gets shorter during a search.
    sheet: {
      width: '100%',
      maxWidth: 720,
      height: '88%',
      maxHeight: 760,
      alignSelf: 'center',
      backgroundColor: paper.page,
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      paddingTop: 10,
      overflow: 'hidden',
    },
    handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: dark ? '#33406A' : '#D5D2CA' },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 12 },
    title: { flex: 1, minWidth: 0, fontFamily: 'Newsreader_600SemiBold', fontSize: 24, lineHeight: 32, letterSpacing: -0.4, color: paper.ink },
    close: { width: 38, height: 38, borderRadius: 19, backgroundColor: paper.card, alignItems: 'center', justifyContent: 'center' },
    search: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      height: 48,
      marginHorizontal: 18,
      paddingHorizontal: 16,
      borderRadius: 999,
      borderWidth: 1.5,
      borderColor: paper.line,
      backgroundColor: paper.card,
    },
    searchFocused: { borderColor: paper.ink },
    // The bar shows focus itself, so drop the browser's own box around the text.
    searchInput: { ...med, flex: 1, minWidth: 0, height: '100%', fontSize: 15, color: paper.ink, outlineStyle: 'none' } as never,
    scroll: { flex: 1, marginTop: 14 },
    content: { paddingHorizontal: 18, paddingBottom: 24 },
    error: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: dark ? '#3A1F1D' : '#FBEAE8', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, marginBottom: 12 },
    errorText: { ...med, flex: 1, fontSize: 13, lineHeight: 18, color: dark ? '#FF9A8F' : '#B3261E' },
    current: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: paper.hero, borderRadius: 22, padding: 14 },
    currentIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
    currentText: { flex: 1, minWidth: 0 },
    currentLabel: { ...med, fontSize: 12.5, color: paper.heroMuted },
    currentCity: { ...bold, fontSize: 18, lineHeight: 24, color: paper.onHero },
    locate: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 14, borderRadius: 999, backgroundColor: paper.card },
    locateText: { ...bold, fontSize: 13, color: paper.ink },
    sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 20, marginBottom: 10, marginHorizontal: 2 },
    section: { ...bold, fontSize: 13.5, color: paper.muted },
    edit: { ...bold, fontSize: 13.5, color: paper.ink },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%', minHeight: 40, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, borderColor: paper.line, backgroundColor: paper.card },
    chipEditing: { borderStyle: 'dashed', borderColor: paper.faint },
    chipText: { ...bold, flexShrink: 1, fontSize: 14, color: paper.ink },
    states: { backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 22, overflow: 'hidden' },
    stateRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9, paddingLeft: 16, paddingRight: 12 },
    stateRowLine: { borderTopWidth: 1, borderTopColor: paper.line },
    stateName: { ...med, width: 104, fontSize: 13.5, lineHeight: 20, color: paper.muted },
    stateCities: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    city: { maxWidth: '100%', minHeight: 40, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 999, backgroundColor: paper.chip },
    cityOn: { backgroundColor: paper.ink },
    cityText: { ...bold, fontSize: 14, color: paper.ink },
    cityTextOn: { color: paper.onInk },
    soon: { alignItems: 'center', backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 22, paddingVertical: 20, paddingHorizontal: 18, marginBottom: 12 },
    soonIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: paper.chip, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
    soonTitle: { fontFamily: 'Newsreader_600SemiBold', fontSize: 19, lineHeight: 26, color: paper.ink, textAlign: 'center' },
    empty: { alignItems: 'center', paddingVertical: 32, paddingHorizontal: 16 },
    emptyTitle: { ...bold, fontSize: 15.5, color: paper.ink },
    emptyText: { ...med, fontSize: 13.5, lineHeight: 20, color: paper.muted, textAlign: 'center', marginTop: 4 },
    lookUp: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%', minHeight: 44, marginTop: 16, paddingHorizontal: 18, borderRadius: 999, backgroundColor: paper.ink },
    lookUpText: { ...bold, flexShrink: 1, fontSize: 14, color: paper.onInk },
    pressed: { opacity: 0.7 },
  }
})
