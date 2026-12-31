import { useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { decideTimeReport, fetchTimeReports, type TimeReport } from '@/src/services/boardTimes'
import { SUNSET, type BoardName } from '@/src/utils/boardTimes'
import { confirmAction } from '@/src/utils/confirm'
import { shortDate } from '@/src/utils/timeAgo'

const NAMES: BoardName[] = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha', 'Juma']

/**
 * Times visitors sent from a mosque's board. With `mosqueId` for that mosque's admins, without it for the app owner.
 * Nothing shows when none is waiting.
 */
export function TimeReports({ mosqueId, onUsed }: { mosqueId?: string; onUsed?: () => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t, digits, prayerName, formatClock } = useLanguage()
  const [reports, setReports] = useState<TimeReport[]>([])
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      setReports(await fetchTimeReports(mosqueId))
      setError('')
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('correction.loadFail'))
    }
  }, [mosqueId, t])
  useFocusEffect(
    useCallback(() => {
      void load()
    }, [load]),
  )

  const decide = async (report: TimeReport, use: boolean) => {
    if (!use && !(await confirmAction(t('seen.dropAsk'), report.mosqueName, t('seen.drop'), t('mosque.cancel')))) return
    setBusyId(report.id)
    setError('')
    try {
      await decideTimeReport(report.id, use)
      if (use) {
        showToast(t('seen.used'), 'checkmark-circle')
        onUsed?.()
      }
      await load()
    } catch (e) {
      await load()
      setError(e instanceof Error && e.message ? e.message : t('correction.failed'))
    } finally {
      setBusyId(null)
    }
  }
  const clock = (value: string) => (value === SUNSET ? t('seen.sunset') : formatClock(value))

  if (!reports.length && !error) return null
  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{t('seen.waiting')}</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {reports.map((report) => (
        <View key={report.id} style={[styles.card, busyId === report.id && styles.dim]}>
          {mosqueId ? null : (
            <>
              <Text style={styles.name}>{report.mosqueName}</Text>
              {report.area ? <Text style={styles.meta}>{report.area}</Text> : null}
            </>
          )}
          <Text style={styles.meta}>
            {digits(t('seen.by', { name: report.by || t('seen.someone'), count: report.awayM, date: shortDate(report.createdAt) }))}
          </Text>
          {report.same > 0 ? <Text style={styles.same}>{digits(t('seen.same', { count: report.same }))}</Text> : null}
          {report.late ? <Text style={styles.meta}>{t('seen.late')}</Text> : null}
          <View style={styles.times}>
            {NAMES.filter((name) => report.times[name]).map((name) => {
              const now = report.now[name]
              const sent = report.times[name] as string
              return (
                <View key={name} style={styles.row}>
                  <Text style={styles.prayer}>{prayerName(name)}</Text>
                  <View style={styles.clocks}>
                    <Text style={styles.clock}>{clock(sent)}</Text>
                    {now && now !== sent ? <Text style={styles.meta}>{t('correction.shownNow', { value: clock(now) })}</Text> : null}
                  </View>
                </View>
              )
            })}
          </View>
          <View style={styles.actions}>
            <Pressable onPress={() => void decide(report, true)} disabled={busyId !== null} accessibilityRole="button" style={[styles.btn, styles.main]}>
              {busyId === report.id ? <ActivityIndicator color={paper.onInk} /> : <Text style={[styles.btnText, styles.mainText]}>{t('seen.use')}</Text>}
            </Pressable>
            <Pressable onPress={() => void decide(report, false)} disabled={busyId !== null} accessibilityRole="button" style={styles.btn}>
              <Text style={styles.btnText}>{t('seen.drop')}</Text>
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
    wrap: { marginBottom: 14 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 21, lineHeight: 27, color: paper.ink, marginBottom: 8 },
    error: { ...med, fontSize: 13.5, lineHeight: 19, color: mode === 'dark' ? '#FF9A8F' : '#8C1D18', marginBottom: 8 },
    card: { backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 20, padding: 16, marginBottom: 10 },
    name: { ...bold, fontSize: 16, color: paper.ink },
    meta: { ...med, fontSize: 13, lineHeight: 19, color: paper.muted },
    same: { ...bold, fontSize: 13.5, lineHeight: 20, color: mode === 'dark' ? '#9FE0C8' : '#1B5E52' },
    times: { marginTop: 8 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 38,
      paddingVertical: 6,
      borderBottomWidth: 1,
      borderBottomColor: paper.line,
    },
    prayer: { ...med, flex: 1, fontSize: 14, color: paper.muted },
    clocks: { alignItems: 'flex-end' },
    clock: { ...bold, fontSize: 15, color: paper.ink },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
    btn: { alignItems: 'center', justifyContent: 'center', minHeight: 42, paddingHorizontal: 16, borderRadius: 999, backgroundColor: paper.chip },
    btnText: { ...bold, fontSize: 13.5, color: paper.ink },
    main: { backgroundColor: paper.ink },
    mainText: { color: paper.onInk },
    dim: { opacity: 0.6 },
  }
})
