import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles } from '@/src/context/ThemeContext'
import { saveLastCall, useLastCall } from '@/src/services/lastCall'
import { dateKey } from '@/src/services/prayerTracker'
import { endPause, pausedOn, startPause } from '@/src/utils/lastCall'

const DAYS = [3, 5, 7, 10]

/** For women: days without namaz, with no reminders and nothing counted as missed. */
export function NamazPause() {
  const styles = useStyles()
  const { t, digits, language } = useLanguage()
  const settings = useLastCall()
  const [open, setOpen] = useState(false)
  if (!settings) return null
  const { pause } = settings
  const now = new Date()
  const paused = pausedOn(pause, dateKey(now))
  const locale = language === 'hi' ? 'hi-IN' : language === 'ur' ? 'ur-PK' : language === 'ar' ? 'ar' : 'en-US'
  const until = paused ? new Date(`${pause.ranges[pause.ranges.length - 1].to}T12:00:00`) : null

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.copy}>
          <Text style={styles.title}>{t('pause.title')}</Text>
          <Text style={styles.detail}>
            {until ? t('pause.until', { date: digits(until.toLocaleDateString(locale, { day: 'numeric', month: 'long' })) }) : t('pause.hint')}
          </Text>
        </View>
        <Pressable
          onPress={() => (paused ? void saveLastCall({ pause: endPause(pause, now) }) : setOpen(!open))}
          accessibilityRole="button"
          accessibilityState={paused ? undefined : { expanded: open }}
          style={({ pressed }) => [styles.chip, pressed && styles.pressed]}>
          <Text style={styles.chipText}>{t(paused ? 'pause.end' : 'pause.start')}</Text>
        </Pressable>
      </View>
      {open && !paused ? (
        <View style={styles.days}>
          {DAYS.map((n) => (
            <Pressable
              key={n}
              onPress={() => {
                setOpen(false)
                void saveLastCall({ pause: startPause(pause, new Date(), n) })
              }}
              accessibilityRole="button"
              style={({ pressed }) => [styles.chip, styles.day, pressed && styles.pressed]}>
              <Text style={styles.chipText}>{t('pause.days', { n })}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    card: { marginHorizontal: 12, marginTop: 16, padding: 14, borderRadius: 22, backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    copy: { flex: 1, minWidth: 0, gap: 2 },
    title: { fontFamily: 'Figtree_700Bold', fontSize: 15, lineHeight: 20, color: paper.ink },
    detail: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 18, color: paper.muted },
    chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    chipText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.ink },
    days: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
    day: { flexGrow: 1 },
    pressed: { opacity: 0.75 },
  }
})
