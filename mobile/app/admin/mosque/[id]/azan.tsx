import { useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native'
import { MosqueAnnouncement } from '@/src/components/MosqueAnnouncement'
import { AzanDoneNotice, GiveAgainButton, GiveAgainDialog } from '@/src/components/AzanDone'
import { OnAirNotice } from '@/src/components/OnAirNotice'
import { radius } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { useTheme } from '@/src/context/ThemeContext'
import { makeAdminStyles } from '@/src/utils/adminTheme'
import { useAzanBroadcast } from '@/src/hooks/useAzanBroadcast'
import { useAuth } from '@/src/context/AuthContext'
import { useMosqueAnnouncement } from '@/src/hooks/useMosqueAnnouncement'
import { fetchManagerMosques } from '@/src/services/api'
import { getLiveSession, refreshLiveSessions, subscribeLiveSessions } from '@/src/store/liveAzanSessions'
import type { Mosque, PrayerName } from '@/src/types'
import { can } from '@/src/utils/adminAccess'
import { isAppAdmin } from '@/src/utils/roles'

const PRAYERS: PrayerName[] = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']

export default function AzanDashboardScreen() {
  const styles = useStyles()
  const { colors } = useTheme()
  const { t, prayerName, placeName, mosqueName } = useLanguage()
  const { id } = useLocalSearchParams<{ id: string }>()
  const { user } = useAuth()
  const [mosque, setMosque] = useState<Mosque | null>(null)
  const [loading, setLoading] = useState(true)
  const broadcast = useAzanBroadcast(id ? String(id) : undefined)
  const announcement = useMosqueAnnouncement(id && mosque && can(mosque, 'messages') ? String(id) : undefined, broadcast.live)
  const [listeners, setListeners] = useState(0)

  const load = useCallback(async () => {
    broadcast.setError('')
    try {
      const list = await fetchManagerMosques()
      const found = list.find((m) => String(m.id) === String(id)) ?? null
      setMosque(found)
      await broadcast.syncLive()
    } catch (e) {
      broadcast.setError(e instanceof Error ? e.message : t('admin.loadFail'))
    } finally {
      setLoading(false)
    }
  }, [broadcast.setError, broadcast.syncLive, id, t])

  useFocusEffect(
    useCallback(() => {
      setLoading(true)
      void load()
      const readCount = () => setListeners(getLiveSession(String(id))?.listeners ?? 0)
      readCount()
      const unsub = subscribeLiveSessions(() => {
        void broadcast.syncLive()
        readCount()
      })
      const timer = setInterval(() => void refreshLiveSessions(), 5000)
      return () => {
        unsub()
        clearInterval(timer)
      }
    }, [broadcast.syncLive, id, load]),
  )

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    )
  }

  if (!mosque) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>{t('admin.notFound')}</Text>
      </View>
    )
  }

  const given = broadcast.givenFor(broadcast.prayer)
  const mm = String(Math.floor(broadcast.elapsed / 60)).padStart(2, '0')
  const ss = String(broadcast.elapsed % 60).padStart(2, '0')
  const elapsed = `${mm}:${ss}`

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <Text style={styles.kicker}>{t('admin.dashboard')}</Text>
      <Text style={styles.title}>{mosqueName(mosque)}</Text>
      <Text style={styles.sub}>{placeName(mosque.area)}</Text>

      <View style={[styles.statusCard, broadcast.live && styles.statusLive]}>
        <View style={styles.statusRow}>
          <View style={[styles.dot, broadcast.live && styles.dotOn]} />
          <View style={{ flex: 1 }}>
            <Text style={styles.statusTitle}>{broadcast.live ? t('admin.onAir') : t('admin.offline')}</Text>
            <Text style={styles.statusMeta}>
              {broadcast.live
                ? listeners > 0
                  ? t('admin.broadcastingListen', { time: elapsed, count: listeners })
                  : t('admin.broadcasting', { time: elapsed })
                : t('admin.startWhen')}
            </Text>
          </View>
        </View>
      </View>

      {!broadcast.nativeAgora ? (
        <Pressable
          style={styles.devHint}
          onPress={() =>
            Alert.alert(t('admin.devTitle'), t('admin.devBody'))
          }>
          <Text style={styles.devHintText}>{t('admin.devHint')}</Text>
        </Pressable>
      ) : null}

      {/* One microphone: no azan button while the announcement uses it. */}
      {broadcast.other ? (
        <OnAirNotice onAir={broadcast.other} onStop={isAppAdmin(user) ? () => void broadcast.onStopOther() : undefined} />
      ) : announcement.phase !== 'idle' || !can(mosque, 'azan') ? null : !broadcast.live ? (
        <>
          <Text style={styles.label}>{t('admin.prayerOptional')}</Text>
          <View style={styles.prayerRow}>
            {(mosque.taraweeh?.enabled ? [...PRAYERS, 'Taraweeh' as const] : PRAYERS).map((p) => {
              const on = broadcast.prayer === p
              return (
                <Pressable
                  key={p}
                  style={[styles.prayerChip, on && styles.prayerChipOn]}
                  onPress={() => broadcast.setPrayer(on ? undefined : p)}>
                  <Text style={[styles.prayerChipText, on && styles.prayerChipTextOn]}>{prayerName(p)}</Text>
                </Pressable>
              )
            })}
          </View>

          {given ? (
            <>
              <AzanDoneNotice done={given} kind="given" />
              <GiveAgainButton disabled={broadcast.busy} onPress={() => void broadcast.onStart()} />
            </>
          ) : (
            <Pressable
              style={[styles.btn, styles.btnStart]}
              disabled={broadcast.busy}
              onPress={() => void broadcast.onStart()}>
              <Text style={styles.btnText}>{broadcast.busy ? t('admin.starting') : t('admin.goLive')}</Text>
            </Pressable>
          )}
        </>
      ) : (
        <Pressable
          style={[styles.btn, styles.btnStop]}
          disabled={broadcast.busy}
          onPress={() => void broadcast.onStop()}>
          <Text style={styles.btnText}>{broadcast.busy ? t('admin.stopping') : broadcast.stopsIn != null ? t('cast.stopsIn', { count: broadcast.stopsIn }) : t('admin.stopAzan')}</Text>
        </Pressable>
      )}

      <GiveAgainDialog done={broadcast.askAgain} onCancel={broadcast.cancelAgain} onConfirm={broadcast.confirmAgain} />
      {broadcast.hint ? <Text style={styles.hint}>{broadcast.hint}</Text> : null}
      {broadcast.error ? <Text style={styles.error}>{broadcast.error}</Text> : null}
      {broadcast.busy || !can(mosque, 'messages') ? null : (
        <MosqueAnnouncement control={announcement} azanLive={broadcast.live || broadcast.other !== null} listeners={listeners} />
      )}

      <View style={styles.help}>
        <Text style={styles.helpTitle}>{t('admin.howTitle')}</Text>
        <Text style={styles.helpText}>{t('admin.howBody')}</Text>
      </View>
    </ScrollView>
  )
}

const useStyles = makeAdminStyles(({ colors }) => ({
  page: { flex: 1, backgroundColor: colors.surface0 },
  content: { padding: 16, paddingBottom: 40 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  kicker: {fontSize: 11,
    fontWeight: '800',
    color: colors.primary,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  title: {fontSize: 22, fontWeight: '800', color: colors.textPrimary },
  sub: {fontSize: 13, color: colors.textMuted, marginTop: 4, marginBottom: 16 },
  statusCard: {
    backgroundColor: colors.surface2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginBottom: 16,
  },
  statusLive: { borderColor: colors.success, backgroundColor: colors.successBg },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dot: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.textMuted },
  dotOn: { backgroundColor: colors.success },
  statusTitle: {color: colors.textPrimary, fontWeight: '800', fontSize: 16 },
  statusMeta: {fontSize: 12, color: colors.textMuted, marginTop: 2 },
  devHint: {
    marginBottom: 12,
    padding: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.warningBg,
    borderWidth: 1,
    borderColor: colors.warningBorder,
  },
  devHintText: {fontSize: 12, color: colors.warningText, lineHeight: 17 },
  label: {fontSize: 12, fontWeight: '700', color: colors.textMuted, marginBottom: 8 },
  prayerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  prayerChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface2,
  },
  prayerChipOn: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  prayerChipText: {fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  prayerChipTextOn: { color: colors.primary },
  btn: { borderRadius: 12, paddingVertical: 16, alignItems: 'center' },
  btnStart: { backgroundColor: colors.success },
  btnStop: { backgroundColor: colors.accent },
  btnText: {color: colors.surface2, fontWeight: '800', fontSize: 16 },
  hint: {marginTop: 12, fontSize: 12, color: colors.textSecondary, lineHeight: 17 },
  error: {marginTop: 10, color: colors.accent, fontWeight: '600', fontSize: 13 },
  help: {
    marginTop: 20,
    padding: 14,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border,
  },
  helpTitle: {color: colors.textPrimary, fontWeight: '800', fontSize: 13, marginBottom: 6 },
  helpText: {fontSize: 12, color: colors.textSecondary, lineHeight: 18 },
}))
