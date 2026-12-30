import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useDeferredValue, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { fetchManagerMosques } from '@/src/services/api'
import type { Mosque } from '@/src/types'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { countryOf, mosqueSearchText, pinOf, stateOf, UNKNOWN_STATE } from '@/src/utils/mosqueGroups'
import { isAppAdmin } from '@/src/utils/roles'

const FIRST_PAGE = 15
const NEXT_PAGE = 30

const byName = (a: Mosque, b: Mosque) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })

function initials(name: string) {
  const parts = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] ?? '?').slice(0, 2)
  return letters.toUpperCase()
}

export default function AdminMosquesScreen() {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const colors = { textMuted: paper.faint, primary: paper.ink }
  const router = useRouter()
  const { user } = useAuth()
  const { t, placeName, mosqueName } = useLanguage()
  const [mosques, setMosques] = useState<Mosque[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [countryFilter, setCountryFilter] = useState<string | null>(null)
  const [stateFilter, setStateFilter] = useState<string | null>(null)
  const [openCities, setOpenCities] = useState<Set<string>>(new Set())
  const [shown, setShown] = useState<Record<string, number>>({})
  const deferredQuery = useDeferredValue(query)

  const load = useCallback(async () => {
    try {
      setMosques(await fetchManagerMosques())
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : t('owner.loadFail'))
    } finally {
      setLoading(false)
    }
  }, [t])

  useFocusEffect(
    useCallback(() => {
      if (!isAppAdmin(user)) {
        router.replace('/admin')
        return
      }
      setLoading(true)
      void load()
    }, [load, user, router]),
  )

  const indexed = useMemo(
    () =>
      mosques.map((m) => {
        const city = (m.city || '').trim() || 'Unknown city'
        return { m, city, country: countryOf(m), state: stateOf(city), text: mosqueSearchText(m) }
      }),
    [mosques],
  )

  const countries = useMemo(() => {
    const counts = new Map<string, number>()
    for (const row of indexed) counts.set(row.country, (counts.get(row.country) ?? 0) + 1)
    return [...counts.entries()].sort((a, b) => b[1] - a[1])
  }, [indexed])

  // With a single country it is selected automatically; with several, "All" shows every country.
  const activeCountry = countryFilter ?? (countries.length === 1 ? countries[0][0] : null)

  const states = useMemo(() => {
    const counts = new Map<string, number>()
    for (const row of indexed) {
      if (activeCountry && row.country !== activeCountry) continue
      counts.set(row.state, (counts.get(row.state) ?? 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => {
      if (a[0] === UNKNOWN_STATE) return 1
      if (b[0] === UNKNOWN_STATE) return -1
      return b[1] - a[1]
    })
  }, [indexed, activeCountry])

  const needle = deferredQuery.trim().toLowerCase()

  const sections = useMemo(() => {
    const words = needle ? needle.split(/\s+/) : []
    const byCity = new Map<string, Mosque[]>()
    let total = 0
    for (const row of indexed) {
      if (activeCountry && row.country !== activeCountry) continue
      if (stateFilter && row.state !== stateFilter) continue
      if (words.length && !words.every((w) => row.text.includes(w))) continue
      if (!byCity.has(row.city)) byCity.set(row.city, [])
      byCity.get(row.city)!.push(row.m)
      total += 1
    }
    const list = [...byCity.entries()]
      .map(([city, items]) => ({ city, items: items.sort(byName) }))
      .sort((a, b) => a.city.localeCompare(b.city))
    return { list, total }
  }, [indexed, activeCountry, stateFilter, needle])

  const edit = (m: Mosque) => router.push({ pathname: '/admin/mosque-form', params: { id: m.id } })

  const renderMosque = (m: Mosque) => {
    const meta = [m.isActive === false ? t('owner.hiddenFromApp') : '', placeName(m.area), pinOf(m)].filter(Boolean).join(' · ')
    return (
      <Pressable key={m.id} style={({ pressed }) => [styles.row, pressed && styles.pressed]} onPress={() => edit(m)}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{initials(m.name)}</Text>
        </View>
        <View style={styles.rowText}>
          <Text style={styles.name} numberOfLines={2}>{mosqueName(m)}</Text>
          {meta ? <Text style={styles.meta} numberOfLines={1}>{meta}</Text> : null}
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
      </Pressable>
    )
  }

  const chip = (key: string | null, label: string, count: number, on: boolean, onPress: () => void) => {
    return (
      <Pressable
        key={key ?? 'all'}
        style={[styles.chip, on && styles.chipOn]}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}>
        <Text style={[styles.chipText, on && styles.chipTextOn]}>
          {label} <Text style={on ? styles.chipCountOn : styles.chipCount}>{count}</Text>
        </Text>
      </Pressable>
    )
  }

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      stickyHeaderIndices={[1]}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}>
      <View style={styles.inner}>
        <Pressable style={styles.add} onPress={() => router.push('/admin/mosque-form')}>
          <Ionicons name="add" size={18} color={paper.onInk} />
          <Text style={styles.addText}>{t('owner.addMosque').replace(/^\+\s*/, '')}</Text>
        </Pressable>
      </View>

      <View style={styles.sticky}>
        <View style={styles.inner}>
          <View style={styles.search}>
            <Ionicons name="search" size={18} color={colors.textMuted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={t('owner.searchMosques')}
              placeholderTextColor={colors.textMuted}
              style={styles.searchInput}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
            />
            {query ? (
              <Pressable onPress={() => setQuery('')} accessibilityLabel={t('common.close')} hitSlop={8}>
                <Ionicons name="close-circle" size={18} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>
          <Text style={styles.chipLabel}>Country</Text>
          <View style={styles.chips}>
            {countries.length > 1 &&
              chip(null, 'All', mosques.length, activeCountry === null, () => {
                setCountryFilter(null)
                setStateFilter(null)
              })}
            {countries.map(([country, count]) =>
              chip(country, country, count, activeCountry === country, () => {
                setCountryFilter(country)
                setStateFilter(null)
              }),
            )}
          </View>
          <Text style={styles.chipLabel}>State</Text>
          <View style={styles.chips}>
            {chip(null, 'All', states.reduce((n, [, c]) => n + c, 0), stateFilter === null, () => setStateFilter(null))}
            {states.map(([state, count]) => chip(state, state, count, stateFilter === state, () => setStateFilter(state)))}
          </View>
        </View>
      </View>

      <View style={styles.inner}>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {loading && !mosques.length ? <ActivityIndicator color={colors.primary} style={styles.spinner} /> : null}
        {!loading && !error && sections.total === 0 ? <Text style={styles.empty}>{t('owner.noMatches')}</Text> : null}

        {sections.list.map(({ city, items }) => {
          const key = `${activeCountry ?? ''}|${stateFilter ?? ''}|${city}`
          const count = shown[key] ?? FIRST_PAGE
          // Cities start closed; a search opens them so matches are visible.
          const isOpen = Boolean(needle) || openCities.has(key)
          return (
            <View key={city} style={styles.section}>
              <Pressable
                style={[styles.cityBar, isOpen && styles.cityBarOpen]}
                accessibilityRole="button"
                accessibilityState={{ expanded: isOpen }}
                onPress={() =>
                  setOpenCities((prev) => {
                    const next = new Set(prev)
                    if (next.has(key)) next.delete(key)
                    else next.add(key)
                    return next
                  })
                }>
                <View style={styles.cityText}>
                  <Text style={styles.sectionTitle}>{city}</Text>
                  <Text style={styles.sectionSub}>{stateOf(city)}</Text>
                </View>
                <View style={styles.count}>
                  <Text style={styles.countText}>{items.length}</Text>
                </View>
                <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={20} color={colors.textMuted} />
              </Pressable>
              {isOpen ? (
              <View style={styles.card}>
                {items.slice(0, count).map((m, i) => (
                  <View key={m.id} style={i > 0 ? styles.divider : undefined}>{renderMosque(m)}</View>
                ))}
                {items.length > count ? (
                  <Pressable
                    style={[styles.more, styles.divider]}
                    onPress={() => setShown((p) => ({ ...p, [key]: count + NEXT_PAGE }))}>
                    <Text style={styles.moreText}>
                      {t('owner.showMore')} ({items.length - count})
                    </Text>
                  </Pressable>
                ) : null}
              </View>
              ) : null}
            </View>
          )
        })}
      </View>
    </ScrollView>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    page: { flex: 1, backgroundColor: paper.page },
    content: { paddingBottom: 40 },
    inner: { width: '100%', maxWidth: 880, alignSelf: 'center', paddingHorizontal: 16 },
    add: {
      flexDirection: 'row',
      gap: 6,
      backgroundColor: paper.ink,
      borderRadius: 999,
      paddingVertical: 14,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 12,
      marginBottom: 12,
    },
    addText: { ...bold, color: paper.onInk, fontSize: 14 },
    sticky: { backgroundColor: paper.page, paddingBottom: 6, zIndex: 2 },
    search: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: paper.card,
      borderWidth: 1,
      borderColor: paper.line,
      borderRadius: 16,
      paddingHorizontal: 14,
      marginBottom: 10,
    },
    searchInput: { flex: 1, paddingVertical: 12, fontSize: 14, fontFamily: 'Figtree_500Medium', color: paper.ink, outlineStyle: 'none' } as never,
    chipLabel: { ...bold, fontSize: 11, letterSpacing: 0.8, textTransform: 'uppercase', color: paper.muted, marginBottom: 6, marginHorizontal: 4 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
    chip: { borderRadius: 999, borderWidth: 1, borderColor: paper.line, backgroundColor: paper.card, paddingHorizontal: 14, paddingVertical: 8 },
    chipOn: { backgroundColor: paper.ink, borderColor: paper.ink },
    chipText: { ...bold, fontSize: 13, color: paper.muted },
    chipTextOn: { color: paper.onInk },
    chipCount: { color: paper.faint, fontFamily: 'Figtree_600SemiBold' },
    chipCountOn: { color: paper.onInk, opacity: 0.7, fontFamily: 'Figtree_600SemiBold' },
    error: { color: '#B3261E', marginVertical: 8, fontFamily: 'Figtree_600SemiBold' },
    spinner: { marginTop: 24 },
    empty: { color: paper.muted, textAlign: 'center', paddingVertical: 32, fontFamily: 'Figtree_500Medium' },
    section: { marginTop: 10 },
    cityBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: paper.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: paper.line,
      paddingHorizontal: 16,
      paddingVertical: 14,
    },
    cityBarOpen: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderBottomWidth: 0 },
    cityText: { flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 8 },
    sectionTitle: { fontFamily: 'Newsreader_600SemiBold', fontSize: 19, color: paper.ink },
    sectionSub: { flex: 1, fontFamily: 'Figtree_500Medium', fontSize: 12, color: paper.muted },
    count: { backgroundColor: paper.chip, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
    countText: { ...bold, fontSize: 12, color: paper.ink },
    card: {
      backgroundColor: paper.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: paper.line,
      overflow: 'hidden',
      borderTopLeftRadius: 0,
      borderTopRightRadius: 0,
    },
    divider: { borderTopWidth: 1, borderTopColor: paper.line },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
    pressed: { opacity: 0.7 },
    avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: paper.chip, alignItems: 'center', justifyContent: 'center' },
    avatarText: { ...bold, fontSize: 13, color: paper.ink },
    rowText: { flex: 1 },
    name: { ...bold, color: paper.ink, fontSize: 14 },
    meta: { color: paper.muted, fontFamily: 'Figtree_500Medium', fontSize: 12, marginTop: 2 },
    more: { alignItems: 'center', paddingVertical: 12 },
    moreText: { ...bold, color: paper.ink, fontSize: 13 },
  }
})
