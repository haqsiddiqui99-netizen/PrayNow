import { MaterialCommunityIcons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useEffect, useState, type ComponentType } from 'react'
import { Pressable, Text, View } from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { paperColors } from '@/src/constants/theme'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { useEventWhen } from '@/src/hooks/useMosqueEvents'
import { useStartBackup } from '@/src/hooks/useStartBackup'
import { deleteBackup, keepPause, stopBackup, useBackup, wantBackup } from '@/src/services/backup'
import { useLastCall } from '@/src/services/lastCall'
import { loadQaza, loadTracker, QAZA_NAMES, qazaBalance } from '@/src/services/prayerTracker'
import { confirmAction } from '@/src/utils/confirm'
import { excusedOn, NO_PAUSE } from '@/src/utils/lastCall'
import { markedDays } from '@/src/utils/records'

/** "Keep my records safe" in Settings, and what is saved while it is on. */
export function BackupRows({ Toggle }: { Toggle: ComponentType<{ on: boolean; onChange: (value: boolean) => void; label: string }> }) {
  const styles = useStyles()
  const paper = paperColors(useTheme().mode)
  const router = useRouter()
  const { user } = useAuth()
  const { t, digits } = useLanguage()
  const when = useEventWhen()
  const backup = useBackup()
  const pause = useLastCall()?.pause ?? NO_PAUSE
  const start = useStartBackup()
  const [busy, setBusy] = useState(false)
  const [counts, setCounts] = useState({ days: 0, qaza: 0 })
  const mine = Boolean(user && backup?.owner === user.id)
  const on = Boolean(backup?.on && mine)
  const savedAt = mine ? backup?.savedAt ?? null : null

  useEffect(() => {
    if (!on) return
    let stopped = false
    void Promise.all([loadTracker(), loadQaza()]).then(([store, qaza]) => {
      if (stopped) return
      const balance = qazaBalance(store, qaza, new Date(), (key) => excusedOn(pause, key))
      setCounts({ days: markedDays(store), qaza: QAZA_NAMES.reduce((sum, name) => sum + balance[name], 0) })
    })
    return () => {
      stopped = true
    }
  }, [on, savedAt, pause])

  if (!backup) return null

  const change = async (value: boolean) => {
    if (busy) return
    if (!user) {
      await wantBackup()
      router.push('/login')
      return
    }
    if (!value) {
      await stopBackup()
      return
    }
    setBusy(true)
    const result = await start(user.id)
    setBusy(false)
    if (result) showToast(result.text, result.ok ? 'checkmark-circle' : 'cloud-offline-outline')
  }
  const remove = async () => {
    if (!(await confirmAction(t('safe.delete'), t('safe.deleteAsk'), t('safe.delete'), t('admin.cancel')))) return
    await deleteBackup().then(
      () => showToast(t('safe.deleted'), 'checkmark-circle'),
      () => showToast(t('safe.fail'), 'cloud-offline-outline'),
    )
  }

  const sub = busy
    ? t('safe.saving')
    : on
      ? savedAt
        ? t('safe.saved', { when: when(new Date(savedAt)) })
        : t('safe.waiting')
      : t(user ? 'safe.sub' : 'safe.subGuest')

  return (
    <>
      <View style={styles.row}>
        <View style={styles.icon}>
          <MaterialCommunityIcons name="cloud-check-outline" size={19} color={paper.ink} />
        </View>
        <View style={styles.copy}>
          <Text style={styles.title}>{t('safe.title')}</Text>
          <Text style={styles.detail}>{sub}</Text>
        </View>
        <Toggle on={on} label={t('safe.title')} onChange={(value) => void change(value)} />
      </View>
      {on ? (
        <View style={styles.list}>
          <Line label={t('track.title')} value={t('safe.days', { n: digits(counts.days) })} />
          <Line label={t('safe.qaza')} value={t('safe.left', { n: digits(counts.qaza.toLocaleString('en-IN')) })} />
          <Line label={t('safe.rest')} value={t('safe.in')} />
          <View style={styles.line}>
            <View style={styles.copy}>
              <Text style={styles.label}>{t('pause.title')}</Text>
              <Text style={styles.detail}>{t(backup.withPause ? 'safe.pauseOn' : 'safe.pauseOff')}</Text>
            </View>
            <Toggle
              on={backup.withPause}
              label={t('pause.title')}
              onChange={(value) => {
                if (user) void keepPause(user.id, value).catch(() => showToast(t('safe.fail'), 'cloud-offline-outline'))
              }}
            />
          </View>
        </View>
      ) : null}
      {mine && savedAt ? (
        <Pressable onPress={() => void remove()} accessibilityRole="button" style={({ pressed }) => [styles.delete, pressed && styles.pressed]}>
          <MaterialCommunityIcons name="trash-can-outline" size={18} color={styles.deleteText.color} />
          <Text style={styles.deleteText}>{t('safe.delete')}</Text>
        </Pressable>
      ) : null}
    </>
  )
}

function Line({ label, value }: { label: string; value: string }) {
  const styles = useStyles()
  return (
    <View style={styles.line}>
      <Text style={[styles.label, styles.copy]}>{label}</Text>
      <Text style={styles.detail}>{value}</Text>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderTopWidth: 1, borderTopColor: paper.line },
    icon: { width: 36, height: 36, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    copy: { flex: 1, minWidth: 0 },
    title: { fontFamily: 'Figtree_600SemiBold', fontSize: 15, lineHeight: 20, color: paper.ink },
    detail: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 18, color: paper.muted },
    list: { marginStart: 62, marginEnd: 14, marginBottom: 6 },
    line: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderTopWidth: 1, borderTopColor: paper.line },
    label: { fontFamily: 'Figtree_600SemiBold', fontSize: 14, lineHeight: 19, color: paper.ink },
    delete: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 8, marginStart: 62, marginEnd: 14, borderTopWidth: 1, borderTopColor: paper.line },
    deleteText: { fontFamily: 'Figtree_700Bold', fontSize: 13.5, color: mode === 'dark' ? '#FF9A8F' : '#8C1D18' },
    pressed: { opacity: 0.7 },
  }
})
