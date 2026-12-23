import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native'
import { CompactTime, JumaTimeFields, PrayerTimeFields, useSaveAfterTyping } from '@/src/components/PrayerTimeFields'
import { radius } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { useTheme } from '@/src/context/ThemeContext'
import { makeAdminStyles } from '@/src/utils/adminTheme'
import { fetchManagerMosques, updateManagerMosqueTimings, updateMosqueTaraweeh } from '@/src/services/api'
import type { JumaSession, Mosque, MosqueTimings, PrayerName, TaraweehSettings } from '@/src/types'
import { getJumaSessions, toJumaTimingsPayload } from '@/src/utils/jumaTimings'

const TARAWEH_NIGHTS = [10, 15, 20, 27, 29] as const
const TARAWEH_RAKAHS = [8, 20] as const
const DEFAULT_TARAWEH: TaraweehSettings = {
  enabled: false,
  startTime: '8:45 PM',
  nights: 27,
  rakahs: 20,
  night: 1,
}

export default function EditTimingsScreen() {
  const styles = useStyles()
  const { colors } = useTheme()
  const { t, mosqueName, digits } = useLanguage()
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const [mosque, setMosque] = useState<Mosque | null>(null)
  const [timings, setTimings] = useState<MosqueTimings | null>(null)
  const [jumaSessions, setJumaSessions] = useState<JumaSession[]>([
    { azan: '', khutba: '', namaz: '' },
  ])
  const [maghribOffset, setMaghribOffset] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')
  const [taraweeh, setTaraweeh] = useState<TaraweehSettings>(DEFAULT_TARAWEH)

  useEffect(() => {
    void (async () => {
      try {
        const list = await fetchManagerMosques()
        const found = list.find((m) => String(m.id) === String(id)) ?? null
        setMosque(found)
        if (found) {
          setTimings(found.timings)
          setMaghribOffset(found.maghribOffsetMinutes == null ? '' : String(found.maghribOffsetMinutes))
          setJumaSessions(
            getJumaSessions(found.jumaTimings, found.timings?.Dhuhr?.azan || ''),
          )
          setTaraweeh({ ...DEFAULT_TARAWEH, ...found.taraweeh })
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : t('admin.loadFail'))
      } finally {
        setLoading(false)
      }
    })()
  }, [id, t])

  const setTime = (prayer: PrayerName, slot: 'azan' | 'jamat', next: string) =>
    setTimings((prev) =>
      prev && { ...prev, [prayer]: { ...prev[prayer], [slot]: next, ...(slot === 'azan' ? { start: next } : null) } },
    )

  const save = async () => {
    if (!mosque || !timings) return
    setSaving(true)
    setError('')
    setOk('')
    try {
      // Left alone when unchanged, so a gap in it never stops the prayer times from saving.
      if (JSON.stringify(taraweeh) !== JSON.stringify({ ...DEFAULT_TARAWEH, ...mosque.taraweeh })) {
        await updateMosqueTaraweeh(mosque.id, {
          ...taraweeh,
          night: Math.min(taraweeh.nights, Math.max(1, taraweeh.night)),
        })
      }
      await updateManagerMosqueTimings(mosque.id, {
        timings,
        maghribOffsetMinutes: maghribOffset === '' ? null : Number(maghribOffset),
        jumaTimings: toJumaTimingsPayload(jumaSessions),
      })
      setOk(t('admin.saved'))
      setTimeout(() => {
        if (router.canGoBack()) router.back()
        else router.replace(`/admin/mosque/${mosque.id}`)
      }, 600)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('admin.timesFail'))
    } finally {
      setSaving(false)
    }
  }

  const saveTyped = useSaveAfterTyping(() => void save())

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    )
  }

  if (!mosque || !timings) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>{t('admin.notFoundShort')}</Text>
      </View>
    )
  }

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.title} numberOfLines={1}>
        {mosqueName(mosque)}
      </Text>

      <View style={[styles.card, styles.timesCard]}>
        <Text style={styles.timesHint}>{t('addMosque.timingsHint')}</Text>
        <PrayerTimeFields
          timings={timings}
          onTime={setTime}
          maghribOffset={maghribOffset}
          onMaghribOffset={setMaghribOffset}
        />
      </View>

      <View style={[styles.card, styles.timesCard, styles.jumaCard]}>
        <JumaTimeFields sessions={jumaSessions} onChange={setJumaSessions} />
      </View>

      <Text style={styles.sectionTitle}>{t('admin.taraweeh')}</Text>
      <View style={styles.card}>
        <Text style={styles.taraweehHint}>
          {t('admin.taraweehHint')}
        </Text>
        <Pressable
          style={[styles.toggle, taraweeh.enabled && styles.toggleOn]}
          onPress={() => setTaraweeh((prev) => ({ ...prev, enabled: !prev.enabled }))}>
          <Text style={[styles.toggleText, taraweeh.enabled && styles.toggleTextOn]}>
            {taraweeh.enabled ? t('admin.taraweehOn') : t('admin.taraweehOff')}
          </Text>
        </Pressable>
        <Text style={styles.fieldLabel}>{t('admin.starts')}</Text>
        <CompactTime
          required
          periodHint="PM"
          label={t('admin.starts')}
          value={taraweeh.startTime}
          onChange={(startTime) => setTaraweeh((prev) => ({ ...prev, startTime }))}
        />
        <Text style={styles.fieldLabel}>{t('admin.nights')}</Text>
        <View style={styles.choiceRow}>
          {TARAWEH_NIGHTS.map((nights) => (
            <Pressable
              key={nights}
              style={[styles.choice, taraweeh.nights === nights && styles.choiceOn]}
              onPress={() =>
                setTaraweeh((prev) => ({
                  ...prev,
                  nights,
                  night: Math.min(prev.night, nights),
                }))
              }>
              <Text style={[styles.choiceText, taraweeh.nights === nights && styles.choiceTextOn]}>{digits(nights)}</Text>
            </Pressable>
          ))}
          <TextInput
            style={[styles.choice, { minWidth: 96, paddingVertical: 8, textAlign: 'center', color: colors.textPrimary }, ![10, 15, 20, 27, 29].includes(taraweeh.nights) && { borderWidth: 2, borderColor: colors.textPrimary }]}
            value={[10, 15, 20, 27, 29].includes(taraweeh.nights) ? '' : String(taraweeh.nights)}
            placeholder={t('venue.customNights')}
            placeholderTextColor={colors.textMuted}
            keyboardType="number-pad"
            maxLength={2}
            onChangeText={(v) => {
              const digitsOnly = v.replace(/\D/g, '')
              if (!digitsOnly) return
              const n = Math.min(30, Math.max(1, Number(digitsOnly)))
              setTaraweeh((prev) => ({ ...prev, nights: n, night: Math.min(prev.night, n) }))
            }}
          />
        </View>
        <Text style={styles.fieldLabel}>{t('admin.rakahsNight')}</Text>
        <View style={styles.choiceRow}>
          {TARAWEH_RAKAHS.map((rakahs) => (
            <Pressable
              key={rakahs}
              style={[styles.choice, taraweeh.rakahs === rakahs && styles.choiceOn]}
              onPress={() => setTaraweeh((prev) => ({ ...prev, rakahs }))}>
              <Text style={[styles.choiceText, taraweeh.rakahs === rakahs && styles.choiceTextOn]}>{digits(rakahs)}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.fieldLabel}>{t('admin.tonightNight')}</Text>
        <View style={styles.nightRow}>
          <Pressable
            style={styles.step}
            onPress={() => setTaraweeh((prev) => ({ ...prev, night: Math.max(1, prev.night - 1) }))}>
            <Text style={styles.stepText}>−</Text>
          </Pressable>
          <Text style={styles.nightValue}>
            {t('admin.nightOf', { night: taraweeh.night, nights: taraweeh.nights })}
          </Text>
          <Pressable
            style={styles.step}
            onPress={() =>
              setTaraweeh((prev) => ({ ...prev, night: Math.min(prev.nights, prev.night + 1) }))
            }>
            <Text style={styles.stepText}>+</Text>
          </Pressable>
        </View>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      {ok ? <Text style={styles.ok}>{ok}</Text> : null}

      <Pressable style={styles.save} disabled={saving} onPress={saveTyped}>
        <Text style={styles.saveText}>{saving ? t('admin.saving') : t('admin.saveTimings')}</Text>
      </Pressable>
    </ScrollView>
  )
}

const useStyles = makeAdminStyles(({ colors }) => ({
  page: { flex: 1, backgroundColor: colors.surface0 },
  content: { padding: 12, paddingBottom: 28 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  title: {fontSize: 16, fontWeight: '800', marginBottom: 10, color: colors.textPrimary },
  sectionTitle: {marginTop: 10,
    marginBottom: 6,
    fontSize: 11,
    fontWeight: '800',
    color: colors.textSecondary,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  card: {
    backgroundColor: colors.surface2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  timesCard: { paddingHorizontal: 12, paddingVertical: 10 },
  timesHint: { fontSize: 12, lineHeight: 17, color: colors.textMuted, marginHorizontal: 4 },
  jumaCard: { marginTop: 10 },
  save: {
    marginTop: 12,
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  saveText: {color: colors.surface2, fontWeight: '800' },
  error: {color: colors.accent, fontWeight: '600', marginTop: 8 },
  ok: {color: colors.success, fontWeight: '700', marginTop: 8 },
  taraweehHint: {fontSize: 12, color: colors.textMuted, lineHeight: 17, marginBottom: 10, marginTop: 8 },
  fieldLabel: {fontSize: 12, fontWeight: '700', color: colors.textSecondary, marginTop: 10, marginBottom: 6 },
  toggle: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 12,
    alignItems: 'center',
    backgroundColor: colors.surface0,
  },
  toggleOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  toggleText: {fontWeight: '800', color: colors.textPrimary },
  toggleTextOn: { color: colors.surface2 },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: {
    minWidth: 48,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface0,
    alignItems: 'center',
  },
  choiceOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  choiceText: {fontWeight: '800', color: colors.textPrimary },
  choiceTextOn: { color: colors.surface2 },
  nightRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  step: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface0,
  },
  stepText: {fontSize: 20, fontWeight: '700', color: colors.textPrimary },
  nightValue: {fontSize: 16, fontWeight: '800', color: colors.textPrimary },
}))
