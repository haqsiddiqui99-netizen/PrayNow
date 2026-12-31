import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Animated,
  Keyboard,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native'
import { useBottomTabBarHeight } from "expo-router/js-tabs"
import { useNavigation } from "expo-router/react-navigation"
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { AppHeader, APP_HEADER_CONTENT_HEIGHT } from '@/src/components/AppHeader'
import { CityPickerSheet } from '@/src/components/CityPickerSheet'
import { CityUnavailableBanner } from '@/src/components/CityUnavailableBanner'
import { DailyCardsHome } from '@/src/components/DailyCardsHome'
import { EidHomeCard } from '@/src/components/EidParts'
import { RamadanHomeCard } from '@/src/components/RamadanParts'
import { JamaatHomeCard } from '@/src/components/JamaatParts'
import { LoadFailed } from '@/src/components/LoadFailed'
import { MosqueCard } from '@/src/components/MosqueCard'
import { ScrollbarInset } from '@/src/components/ScrollbarInset'
import { MosqueFilterChip } from '@/src/components/MosqueFilterSheet'
import { showToast } from '@/src/components/AppToast'
import { MosqueMadhabChip } from '@/src/components/MosqueMadhabChip'
import { MosqueRadiusChips } from '@/src/components/MosqueRadiusChips'
import { MosqueSortBar } from '@/src/components/MosqueSortBar'
import { NearbyMosquesMap } from '@/src/components/NearbyMosquesMap'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { PrayerHomeCard, prayerDayFromConfig } from '@/src/components/PrayerHomeCard'
import { paperColors, radius } from '@/src/constants/theme'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import {
  CITY_RADIUS_KM,
  DEFAULT_MOSQUE_RADIUS_KM,
  filterMosquesByRadius,
  type MosqueRadiusKm,
} from '@/src/constants/mosqueRadius'
import { openNearbyMosquesOnMap } from '@/src/utils/maps'
import { useCityPrayer } from '@/src/context/CityPrayerContext'
import { useLanguage } from '@/src/context/LanguageContext'
import type { TranslationKey } from '@/src/i18n/translations'
import { filterMosquesByFacilities, type FacilityFilterId } from '@/src/utils/facilities'
import { localHijri } from '@/src/utils/ramadanDates'
import { needsScriptRoom, scriptTextStyle } from '@/src/utils/scriptText'
import { refreshEid, useRamadanStamp } from '@/src/hooks/useEid'
import { useLocationText } from '@/src/hooks/useLocationText'
import { useLocation } from '@/src/hooks/useLocation'
import { useMosques } from '@/src/hooks/useMosques'
import type { Mosque } from '@/src/types'
import { getLivePrayerInfo } from '@/src/utils/prayerSchedule'
import { shareToWhatsApp, todayTimesMessage } from '@/src/utils/share'
import {
  filterMosquesByMadhab,
  sortMosques,
  type MosqueMadhabId,
  type MosqueSortMode,
} from '@/src/utils/mosqueSort'

const AnimatedScrollView = Animated.createAnimatedComponent(ScrollView)
const MOSQUE_PAGE_SIZE = 15
/** From this width the distance bar fits beside the "Nearby mosques" title. */
const WIDE_HEADING_WIDTH = 640

type ViewMode = 'list' | 'map'

/** Primary sorts on Home; capacity sorts stay available via farthest/nearest focus. */
const HOME_SORT_MODES: ReadonlyArray<MosqueSortMode> = [
  'nearest',
  'early-namaz',
  'late-namaz',
  'farthest',
]

const DEFAULT_TRAVEL_MODE = 'driving' as const

export default function HomeScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const router = useRouter()
  const navigation = useNavigation()
  const insets = useSafeAreaInsets()
  const tabBarHeight = useBottomTabBarHeight()
  const scrollRef = useRef<ScrollView>(null)
  const scrollY = useRef(new Animated.Value(0)).current
  const lang = useLanguage()
  const { t, language, formatRadius, placeName, digits } = lang
  const { width: windowWidth, height: windowHeight } = useWindowDimensions()
  const wideHeading = windowWidth >= WIDE_HEADING_WIDTH
  /** Where the search box sits inside the scroll content: list + card + row offsets. */
  const searchY = useRef({ list: 0, card: 0, row: 0 })
  const { config: cityPrayer, reload: reloadCityPrayer } = useCityPrayer()
  const {
    location,
    loading: locLoading,
    refresh: refreshLoc,
    locateCity,
    selectCity,
    selectSavedLocation,
    removeSavedLocation,
    searchAddress,
    savedLocations,
  } = useLocation()
  const { mosques, loading, failed, reload, citySupported, detectedCity, supportedCity } = useMosques(location)
  const [prayerInfo, setPrayerInfo] = useState(() => getLivePrayerInfo(new Date(), cityPrayer))
  const [sortMode, setSortMode] = useState<MosqueSortMode>('nearest')
  const [madhabFilter, setMadhabFilter] = useState<MosqueMadhabId[]>([])
  const [facilityFilter, setFacilityFilter] = useState<FacilityFilterId[]>([])
  const [venueFilter, setVenueFilter] = useState<'juma_only' | 'taraweeh_only' | null>(null)
  const [radiusKm, setRadiusKm] = useState<MosqueRadiusKm>(DEFAULT_MOSQUE_RADIUS_KM)
  const [cityPickerOpen, setCityPickerOpen] = useState(false)
  const [now, setNow] = useState(new Date())
  // Drawn again when the dates of Ramadan change.
  useRamadanStamp()
  const hijriParts = localHijri(now)
  const hijriToday = digits(`${hijriParts.day} ${t(`hijri.${hijriParts.month}` as TranslationKey)} ${hijriParts.year}`)
  const prayerDay = useMemo(() => prayerDayFromConfig(cityPrayer, hijriToday), [cityPrayer, hijriToday])
  const [mosqueSearch, setMosqueSearch] = useState('')
  const [searchFocused, setSearchFocused] = useState(false)
  const [viewMode, setViewMode] = useState<ViewMode>('list')
  const [peekMosque, setPeekMosque] = useState<Mosque | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [measuredHeaderHeight, setMeasuredHeaderHeight] = useState<number | null>(null)

  const headerHeight = measuredHeaderHeight ?? APP_HEADER_CONTENT_HEIGHT + insets.top

  // The search box goes to the top of the screen, where the keyboard can't cover it. Android draws the keyboard
  // over the app without resizing it, so nothing else moves the box.
  const searchInput = useRef<TextInput>(null)
  const offsetY = useRef(0)
  const raiseSearch = useCallback(
    (animated: boolean) => {
      const { list, card, row } = searchY.current
      const y = Math.max(0, list + card + row - insets.top - 12)
      if (Math.abs(offsetY.current - y) > 4) scrollRef.current?.scrollTo({ y, animated })
    },
    [insets.top],
  )
  // Once the keyboard is up, also when it reopens for a box that never lost focus.
  useEffect(() => {
    if (Platform.OS === 'web') return
    let settle: ReturnType<typeof setTimeout> | undefined
    const shown = Keyboard.addListener('keyboardDidShow', () => {
      if (!searchInput.current?.isFocused()) return
      setSearchFocused(true)
      raiseSearch(true)
      // Again without animation, in case a redraw of the list stopped the first one.
      clearTimeout(settle)
      settle = setTimeout(() => {
        if (searchInput.current?.isFocused()) raiseSearch(false)
      }, 450)
    })
    return () => {
      shown.remove()
      clearTimeout(settle)
    }
  }, [raiseSearch])
  // Typing changes the list below, which can move the box.
  useEffect(() => {
    if (!searchFocused) return
    const timer = setTimeout(() => raiseSearch(false), 80)
    return () => clearTimeout(timer)
  }, [searchFocused, mosqueSearch, raiseSearch])

  const headerTranslateY = scrollY.interpolate({
    inputRange: [0, Math.max(headerHeight, 1)],
    outputRange: [0, -headerHeight],
    extrapolate: 'clamp',
  })

  useEffect(() => {
    setPrayerInfo(getLivePrayerInfo(new Date(), cityPrayer))
  }, [cityPrayer])

  const refreshHome = useCallback(
    async (options?: { scrollToTop?: boolean }) => {
      if (options?.scrollToTop) {
        scrollRef.current?.scrollTo({ y: 0, animated: true })
      }
      setRefreshing(true)
      const current = new Date()
      setNow(current)
      setPrayerInfo(getLivePrayerInfo(current, cityPrayer))
      try {
        await Promise.all([reload(), reloadCityPrayer(), refreshLoc(), refreshEid(true)])
      } finally {
        setRefreshing(false)
      }
    },
    [cityPrayer, reload, reloadCityPrayer, refreshLoc],
  )

  useEffect(() => {
    const unsubscribe = navigation.addListener('tabPress', () => {
      void refreshHome({ scrollToTop: true })
    })
    return unsubscribe
  }, [navigation, refreshHome])

  useEffect(() => {
    const t = setInterval(() => {
      const current = new Date()
      // `now` only drives the Hijri date, so keep the same state (no re-render) unless the day changed.
      setNow((prev) => (prev.toDateString() === current.toDateString() ? prev : current))
      setPrayerInfo(getLivePrayerInfo(current, cityPrayer))
    }, 30000)
    return () => clearInterval(t)
  }, [cityPrayer])

  const searchQuery = mosqueSearch.trim().toLowerCase()
  const nearbyAll = useMemo(() => {
    const base = venueFilter ? mosques.filter((m) => m.venueType === venueFilter) : mosques
    const filtered = filterMosquesByFacilities(filterMosquesByMadhab(base, madhabFilter), facilityFilter)
    const byRadius = filterMosquesByRadius(sortMosques(filtered, sortMode), radiusKm)
    if (!searchQuery) return byRadius
    return byRadius.filter((m) => {
      const latin = `${m.name} ${m.area} ${m.address}`
      // Match either script, so typing "Jama" or "जामा" both work.
      const haystack = `${latin} ${placeName(latin)}`.toLowerCase()
      return haystack.includes(searchQuery)
    })
  }, [mosques, madhabFilter, facilityFilter, venueFilter, sortMode, radiusKm, searchQuery])
  // Render in pages: building hundreds of cards at once makes the Home screen slow.
  const [visibleCount, setVisibleCount] = useState(MOSQUE_PAGE_SIZE)
  useEffect(() => {
    setVisibleCount(MOSQUE_PAGE_SIZE)
    // Not on every change of the mosques: their distances change as the person moves.
  }, [location.supportedCity?.id, madhabFilter, facilityFilter, venueFilter, sortMode, radiusKm, searchQuery])
  const nearby = useMemo(() => nearbyAll.slice(0, visibleCount), [nearbyAll, visibleCount])
  const nearbyTotal = nearbyAll.length
  const activeFilterCount =
    (radiusKm !== DEFAULT_MOSQUE_RADIUS_KM ? 1 : 0) + facilityFilter.length
  const selectedLocationId = savedLocations.find(
    (item) =>
      item.city === location.city &&
      Math.abs(item.lat - location.lat) < 0.02 &&
      Math.abs(item.lng - location.lng) < 0.02,
  )?.id ?? savedLocations[0]?.id ?? null

  const headerLocationText = useLocationText(location, locLoading)

  const radiusScope =
    radiusKm >= CITY_RADIUS_KM
      ? t('mosques.inCity')
      : t('mosques.within', { radius: formatRadius(radiusKm) })

  const nearbyCountText = loading ? t('common.updating') : digits(`${nearbyTotal} ${radiusScope}`)

  // A new range shows "10 mosques within 5 km" rising from the tab bar for 2 seconds, once the list is ready.
  const rangeToast = useRef(false)
  const pickRadius = (next: MosqueRadiusKm) => {
    if (next === radiusKm) return
    rangeToast.current = true
    setRadiusKm(next)
  }
  useEffect(() => {
    if (!rangeToast.current || loading) return
    rangeToast.current = false
    const key = nearbyTotal === 0 ? 'home.rangeNone' : nearbyTotal === 1 ? 'home.rangeOne' : 'home.rangeMany'
    showToast(digits(t(key, { count: nearbyTotal, scope: radiusScope })), 'location-outline')
  }, [radiusKm, nearbyTotal, loading, radiusScope, digits, t])

  const nearbyRadius = (
    <MosqueRadiusChips variant="bar" value={radiusKm} onChange={pickRadius} fullWidth={!wideHeading} />
  )

  const venueChips = useMemo(() => {
    const chips: { type: 'juma_only' | 'taraweeh_only'; label: string }[] = []
    if (mosques.some((m) => m.venueType === 'juma_only')) chips.push({ type: 'juma_only', label: t('venue.jumaOnlyTag') })
    if (mosques.some((m) => m.venueType === 'taraweeh_only')) chips.push({ type: 'taraweeh_only', label: t('venue.taraweehOnlyTag') })
    return chips
  }, [mosques, t])

  const nearbySort = (
    <MosqueSortBar
      value={sortMode}
      onChange={setSortMode}
      compact
      modes={HOME_SORT_MODES}
      showIcons={false}
      hintBackgroundColor={mode === 'dark' ? '#141B31' : '#FFFFFF'}
      trailing={
        <>
          {venueChips.map((v) => {
            const on = venueFilter === v.type
            return (
              <Pressable
                key={v.type}
                onPress={() => setVenueFilter(on ? null : v.type)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                style={[styles.jumaChip, on && styles.jumaChipOn]}>
                <Text style={[styles.jumaChipText, on && styles.jumaChipTextOn]}>{v.label}</Text>
              </Pressable>
            )
          })}
          <MosqueMadhabChip value={madhabFilter} onChange={setMadhabFilter} />
          <MosqueFilterChip
            facilities={facilityFilter}
            onChangeFacilities={setFacilityFilter}
            onClearAll={() => setFacilityFilter([])}
            activeCount={activeFilterCount}
          />
        </>
      }
    />
  )

  const filtersOn = madhabFilter.length + facilityFilter.length > 0
  const emptyNearby = (
    <View>
      <Text style={styles.emptyNearby}>
        {searchQuery
          ? t('mosques.emptySearch', { query: mosqueSearch.trim() })
          : filtersOn
            ? t('mosques.emptyMadhab')
            : t('mosques.emptyHint', { city: supportedCity?.name ?? '' })}
      </Text>
      {filtersOn ? (
        <Pressable
          style={styles.emptyClear}
          onPress={() => {
            setMadhabFilter([])
            setFacilityFilter([])
          }}
          accessibilityRole="button">
          <Text style={styles.emptyClearText}>{t('filter.clearFilters')}</Text>
        </Pressable>
      ) : null}
    </View>
  )

  return (
    <View style={styles.page}>
      <ScrollbarInset id="home-scroll" top={headerHeight} bottom={tabBarHeight} />
      <AnimatedScrollView
        ref={scrollRef}
        id="home-scroll"
        scrollIndicatorInsets={{ top: headerHeight - insets.top }}
        style={styles.scroll}
        contentContainerStyle={{ paddingBottom: tabBarHeight + 12 }}
        scrollEventThrottle={16}
        alwaysBounceVertical
        overScrollMode="always"
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: true,
          listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
            const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent
            offsetY.current = contentOffset.y
            if (contentOffset.y + layoutMeasurement.height > contentSize.height - 800) {
              setVisibleCount((c) => (c < nearbyAll.length ? c + MOSQUE_PAGE_SIZE : c))
            }
          },
        })}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              void refreshHome()
            }}
            tintColor={paper.ink}
            colors={[paper.ink]}
            progressViewOffset={Platform.OS === 'android' ? headerHeight : 0}
            progressBackgroundColor={paper.card}
          />
        }>
        <View style={{ height: headerHeight }} />

        <View style={styles.prayerSection}>
          <PrayerHomeCard
            data={prayerDay}
            lat={cityPrayer.lat}
            lon={cityPrayer.lng}
            storage={AsyncStorage}
            onOpenRamadan={() => router.push('/ramadan')}
          />
          <Pressable
            onPress={() =>
              void shareToWhatsApp(
                todayTimesMessage(lang, location.supportedCity?.name ?? cityPrayer.city, prayerDay),
              )
            }
            accessibilityRole="button"
            style={({ pressed }) => [styles.shareToday, pressed && { opacity: 0.8 }]}>
            <Ionicons name="logo-whatsapp" size={15} color={paper.ink} />
            <Text style={styles.shareTodayText}>{t('share.today')}</Text>
          </Pressable>
        </View>

        <JamaatHomeCard mosques={mosques} />
        <RamadanHomeCard />
        <EidHomeCard mosques={mosques} />
        <DailyCardsHome />

        <View style={styles.mosqueList} onLayout={(e) => (searchY.current.list = e.nativeEvent.layout.y)}>
          <View style={styles.nearbyCard} onLayout={(e) => (searchY.current.card = e.nativeEvent.layout.y)}>
          {!citySupported && !locLoading && (
            <CityUnavailableBanner detectedCity={detectedCity} />
          )}
          <View
            style={[
              styles.nearbyHeadingRow,
              needsScriptRoom(language) && styles.nearbyHeadingRowScript,
              wideHeading && styles.nearbyHeadingRowWide,
            ]}>
            <Text style={[styles.nearbyTitle, wideHeading && styles.nearbyTitleWide, scriptTextStyle(22, language)]} numberOfLines={2}>
              {t('home.nearby')}
            </Text>
            <Text style={[styles.nearbyCount, wideHeading && styles.nearbyCountWide, scriptTextStyle(12, language)]} numberOfLines={1}>
              {nearbyCountText}
            </Text>
            {wideHeading ? nearbyRadius : null}
          </View>
          {wideHeading ? null : nearbyRadius}
          <View style={styles.searchRow} onLayout={(e) => (searchY.current.row = e.nativeEvent.layout.y)}>
            <View style={[styles.searchWrap, searchFocused && styles.searchWrapFocused]}>
              <Ionicons name="search" size={15} color={searchFocused ? paper.ink : paper.muted} style={styles.searchIcon} />
              <TextInput
                ref={searchInput}
                style={styles.searchInput}
                placeholder={
                  radiusKm >= CITY_RADIUS_KM
                    ? t('home.searchInCity')
                    : t('home.searchInRange')
                }
                placeholderTextColor={paper.faint}
                value={mosqueSearch}
                onChangeText={setMosqueSearch}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setSearchFocused(false)}
                returnKeyType="search"
                autoCorrect={false}
                autoCapitalize="none"
                clearButtonMode="while-editing"
              />
              {mosqueSearch.length > 0 ? (
                <Pressable onPress={() => setMosqueSearch('')} hitSlop={8} accessibilityLabel={t('common.clearSearch')}>
                  <Ionicons name="close-circle" size={16} color={paper.muted} />
                </Pressable>
              ) : null}
            </View>
            <View style={styles.viewToggle}>
              <Pressable
                style={[styles.viewToggleBtn, viewMode === 'list' && styles.viewToggleBtnActive]}
                onPress={() => setViewMode('list')}
                accessibilityRole="button"
                aria-selected={viewMode === 'list'}
                accessibilityLabel={t('common.viewList')}>
                <Ionicons name="list" size={16} color={viewMode === 'list' ? paper.onInk : paper.muted} />
              </Pressable>
              <Pressable
                style={[styles.viewToggleBtn, viewMode === 'map' && styles.viewToggleBtnActive]}
                onPress={() => setViewMode('map')}
                accessibilityRole="button"
                aria-selected={viewMode === 'map'}
                accessibilityLabel={t('common.viewMap')}>
                <Ionicons name="map" size={16} color={viewMode === 'map' ? paper.onInk : paper.muted} />
              </Pressable>
            </View>
          </View>
          {nearbySort}
          {!loading && !failed && citySupported && nearbyTotal === 0 && viewMode === 'list' ? emptyNearby : null}
          </View>
          {viewMode === 'map' ? (
            <View style={styles.mapSection}>
              <NearbyMosquesMap
                mosques={nearby}
                userLat={location.lat}
                userLng={location.lng}
                selectedId={peekMosque?.id ?? null}
                onSelectMosque={(m) => setPeekMosque(m)}
                onOpenInGoogleMaps={() =>
                  void openNearbyMosquesOnMap(nearby, location.lat, location.lng, DEFAULT_TRAVEL_MODE)
                }
              />
              {peekMosque ? (
                <View style={styles.mapSelectedCard}>
                  <MosqueCard mosque={peekMosque} travelMode={DEFAULT_TRAVEL_MODE} homeCompact />
                </View>
              ) : nearby.length > 0 ? (
                // Android shows a list, with no pins.
                Platform.OS !== 'android' ? <Text style={styles.mapHint}>{t('map.tapPin')}</Text> : null
              ) : failed ? (
                <LoadFailed message={t('mosques.loadFail')} onRetry={() => void reload()} />
              ) : (
                emptyNearby
              )}
            </View>
          ) : loading && nearbyTotal === 0 ? (
            <ActivityIndicator color={paper.ink} style={styles.loader} />
          ) : failed ? (
            <LoadFailed message={t('mosques.loadFail')} onRetry={() => void reload()} />
          ) : (
            nearby.map((m, i) => (
              <Fragment key={m.id}>
                {i > 0 ? (
                  <View style={styles.divider}>
                    <View style={styles.dividerLine} />
                    <MaterialCommunityIcons name="mosque" size={15} color={paper.muted} />
                    <Text style={[styles.dividerText, scriptTextStyle(12.5, language)]} numberOfLines={1}>
                      {digits(t('home.mosqueOf', { n: i + 1, total: nearbyTotal }))}
                    </Text>
                    <View style={styles.dividerLine} />
                  </View>
                ) : null}
                <MosqueCard mosque={m} travelMode={DEFAULT_TRAVEL_MODE} homeCompact listed />
              </Fragment>
            ))
          )}
        </View>
        {/* Room below a short result list, so the search box can still scroll up above the keyboard. */}
        {searchFocused ? <View style={{ height: windowHeight }} /> : null}
      </AnimatedScrollView>


      <CityPickerSheet
        visible={cityPickerOpen}
        selectedLocationId={selectedLocationId}
        selectedCityName={location.supportedCity?.name ?? location.city}
        savedLocations={savedLocations}
        onSelectCity={selectCity}
        onSelectSavedLocation={selectSavedLocation}
        onRemoveSavedLocation={removeSavedLocation}
        onSearchAddress={searchAddress}
        searching={locLoading}
        onUseCurrentLocation={locateCity}
        onClose={() => setCityPickerOpen(false)}
      />

      <Animated.View
        style={[
          styles.headerWrap,
          styles.boxNonePointerEvents,
          { transform: [{ translateY: headerTranslateY }] },
        ]}>
        <AppHeader
          locationText={headerLocationText}
          onPressLocation={() => setCityPickerOpen(true)}
          topInset={insets.top}
          onMeasureHeight={setMeasuredHeaderHeight}
        />
      </Animated.View>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
  jumaChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: paper.line,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  jumaChipOn: { backgroundColor: paper.ink, borderColor: paper.ink },
  jumaChipText: { fontSize: 12, fontWeight: '700', color: paper.ink },
  jumaChipTextOn: { color: paper.onInk },
  page: { flex: 1, backgroundColor: paper.page },
  headerWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 12,
  },
  boxNonePointerEvents: { pointerEvents: 'box-none' },
  scroll: { flex: 1 },
  section: { paddingHorizontal: 14, marginTop: 12 },
  prayerSection: { marginTop: 12 },
  shareToday: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: paper.chip,
  },
  shareTodayText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.ink },
  nearbyCard: {
    marginTop: 0,
    marginBottom: 0,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 12,
    borderRadius: 0,
    backgroundColor: paper.card,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: paper.line,
  },
  nearbyHeadingRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
    overflow: 'visible',
  },
  /** Baseline alignment clips Devanagari ascent; center the row for Hindi/Urdu. */
  nearbyHeadingRowScript: {
    alignItems: 'center',
    paddingTop: 2,
  },
  nearbyHeadingRowWide: { alignItems: 'center', gap: 10, marginBottom: 0 },
  nearbyTitleWide: { flexGrow: 0 },
  /** Takes the free space, which pushes the distance bar to the far end. */
  nearbyCountWide: { flexGrow: 1, marginTop: 5 },
  nearbyTitle: {
    flexShrink: 1,
    flexGrow: 1,
    fontSize: 22,
    lineHeight: 32,
    fontFamily: 'Newsreader_600SemiBold',
    color: paper.ink,
    letterSpacing: -0.4,
    overflow: 'visible',
  },
  nearbyCount: {
    flexShrink: 0,
    fontSize: 12,
    lineHeight: 18,
    fontFamily: 'Figtree_600SemiBold',
    color: paper.muted,
  },

  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, marginBottom: 10 },
  viewToggle: {
    flexShrink: 0,
    flexDirection: 'row',
    backgroundColor: paper.chip,
    borderRadius: radius.pill,
    padding: 3,
  },
  viewToggleBtn: {
    width: 40,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
  },
  viewToggleBtnActive: {
    backgroundColor: paper.ink,
  },
  mapSection: {
    paddingHorizontal: 14,
    paddingTop: 10,
  },
  mapSelectedCard: {
    marginTop: 10,
  },
  mapHint: {
    marginTop: 10,
    textAlign: 'center',
    fontFamily: 'Figtree_500Medium',
    color: paper.muted,
    fontSize: 13,
  },
  emptyClear: { alignSelf: 'center', marginBottom: 10, paddingHorizontal: 18, paddingVertical: 10, borderRadius: radius.pill, backgroundColor: paper.ink },
  emptyClearText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.onInk },
  emptyNearby: {
    fontFamily: 'Figtree_500Medium',
    fontSize: 13,
    lineHeight: 19,
    color: paper.muted,
    textAlign: 'center',
    paddingVertical: 16,
    paddingHorizontal: 8,
  },
  mosqueList: { paddingTop: 0, marginTop: 0 },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 14, paddingHorizontal: 20 },
  dividerLine: { flex: 1, height: 1, backgroundColor: mode === 'dark' ? paper.line : '#D3D8DF' },
  dividerText: { fontFamily: 'Figtree_600SemiBold', fontSize: 12.5, color: paper.muted },
  loader: { marginTop: 16, alignSelf: 'center' },
  searchWrap: {
    flex: 1,
    minWidth: 0,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: paper.chip,
    borderRadius: radius.pill,
    // Always there, so the bar does not shift when the focus colour appears.
    borderWidth: 1.5,
    borderColor: paper.chip,
    paddingHorizontal: 14,
  },
  searchWrapFocused: { borderColor: paper.ink, backgroundColor: paper.card },
  searchIcon: { marginRight: 8 },
  searchInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 10,
    fontFamily: 'Figtree_500Medium',
    fontSize: 14,
    color: paper.ink,
    // The bar shows focus itself, so drop the browser's own box around the text.
    outlineStyle: 'none',
  } as never,
  peekHint: {
    fontSize: 11,
    fontFamily: 'Figtree_500Medium',
    color: paper.muted,
    marginTop: 2,
    lineHeight: 16,
  },
  }
})
