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
import { radius } from '@/src/constants/theme'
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
  const { colors } = useTheme()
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
    const meta = [placeName(m.area), pinOf(m)].filter(Boolean).join(' · ')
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
          <Ionicons name="add" size={18} color="#fff" />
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

const useStyles = makeStyles(({ colors }) => ({
  page: { flex: 1, backgroundColor: colors.surface0 },
  content: { paddingBottom: 40 },
  inner: { width: '100%', maxWidth: 880, alignSelf: 'center', paddingHorizontal: 16 },
  add: {
    flexDirection: 'row',
    gap: 6,
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 16,
    marginBottom: 12,
  },
  addText: { color: '#fff', fontWeight: '800' },
  sticky: { backgroundColor: colors.surface0, paddingBottom: 6, zIndex: 2 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  searchInput: { flex: 1, paddingVertical: 12, fontSize: 14, color: colors.textPrimary, outlineStyle: 'none' } as never,
  chipLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase', color: colors.textMuted, marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  chip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface2,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chipOn: { backgroundColor: colors.textPrimary, borderColor: colors.textPrimary },
  chipText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  chipTextOn: { color: colors.surface2 },
  chipCount: { color: colors.textMuted, fontWeight: '600' },
  chipCountOn: { color: colors.surface2, opacity: 0.7, fontWeight: '600' },
  error: { color: colors.accent, marginVertical: 8 },
  spinner: { marginTop: 24 },
  empty: { color: colors.textMuted, textAlign: 'center', paddingVertical: 32 },
  section: { marginTop: 10 },
  cityBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  cityBarOpen: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderBottomWidth: 0 },
  cityText: { flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 8, paddingHorizontal: 4 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: colors.textPrimary },
  sectionSub: { flex: 1, fontSize: 12, color: colors.textMuted },
  count: { backgroundColor: colors.surface1, borderRadius: 10, paddingHorizontal: 9, paddingVertical: 2 },
  countText: { fontSize: 12, fontWeight: '800', color: colors.textSecondary },
  card: {
    backgroundColor: colors.surface2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    borderTopLeftRadius: 0,
    borderTopRightRadius: 0,
  },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 11 },
  pressed: { opacity: 0.7 },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.successBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 13, fontWeight: '800', color: colors.successText },
  rowText: { flex: 1 },
  name: { color: colors.textPrimary, fontWeight: '700', fontSize: 14 },
  meta: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  more: { alignItems: 'center', paddingVertical: 12 },
  moreText: { color: colors.primary, fontWeight: '800', fontSize: 13 },
}))
