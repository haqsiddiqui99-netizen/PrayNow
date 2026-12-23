import { Ionicons } from '@expo/vector-icons'
import { useEffect, useRef, useState } from 'react'
import { Keyboard, Pressable, Text, TextInput, View } from 'react-native'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import type { JumaSession, MosqueTimings, PrayerName } from '@/src/types'

const CLOCK_PRAYERS: PrayerName[] = ['Fajr', 'Dhuhr', 'Asr', 'Isha']
const JUMA_PARTS = ['azan', 'khutba', 'namaz'] as const

function inkColor(mode: string) {
  return mode === 'dark' ? '#EEF1FA' : '#0F1F2E'
}

function partsOf(value: string) {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour < 1 || hour > 12 || minute > 59) return null
  return { hour, minute, period: match[3].toUpperCase() as 'AM' | 'PM' }
}

function clockOf(hour: number, minute: number, period: 'AM' | 'PM') {
  return `${hour}:${String(minute).padStart(2, '0')} ${period}`
}

/**
 * Hours are 1–12. Typing into a box that is already full starts it again from the new digit,
 * so a time can be changed without deleting it first.
 */
function hourDigits(text: string) {
  let digits = text.replace(/\D/g, '').replace(/^0+/, '')
  if (digits.length > 2 || (digits.length === 2 && Number(digits) > 12)) digits = digits.slice(-1)
  return digits === '0' ? '' : digits
}

/** Minutes are 00–59. Like the hour, a digit typed into a full box starts it again. */
function minuteDigits(text: string) {
  let digits = text.replace(/\D/g, '')
  if (digits.length > 2 || (digits.length === 2 && Number(digits) > 59)) digits = digits.slice(-1)
  return digits.length === 1 && Number(digits) > 5 ? `0${digits}` : digits
}

/** A time typed as hour and minute, with a tap to switch AM and PM. */
export function CompactTime({
  value,
  onChange,
  periodHint,
  label,
  required = false,
}: {
  value: string
  onChange: (next: string) => void
  periodHint: 'AM' | 'PM'
  /** Read out by screen readers. */
  label?: string
  /** Emptying the box puts the saved time back. */
  required?: boolean
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const ink = inkColor(mode)
  const parsed = partsOf(value)
  const [hourText, setHourText] = useState(parsed ? String(parsed.hour) : '')
  const [minuteText, setMinuteText] = useState(parsed ? String(parsed.minute).padStart(2, '0') : '')
  const [period, setPeriod] = useState<'AM' | 'PM'>(parsed?.period ?? periodHint)
  const placeholder = mode === 'dark' ? '#8F9BC0' : '#9AA3AE'

  useEffect(() => {
    const next = partsOf(value)
    setHourText(next ? String(next.hour) : '')
    setMinuteText(next ? String(next.minute).padStart(2, '0') : '')
    if (next) setPeriod(next.period)
  }, [value])

  const revert = () => {
    const saved = partsOf(value)
    setHourText(saved ? String(saved.hour) : '')
    setMinuteText(saved ? String(saved.minute).padStart(2, '0') : '')
  }

  const finish = (nextHour: string, nextMinute: string, nextPeriod: 'AM' | 'PM') => {
    const hour = hourDigits(nextHour)
    // An hour alone means on the hour: "5" is 5:00.
    const minute = hour && !nextMinute ? '00' : minuteDigits(nextMinute)
    setHourText(hour)
    setMinuteText(minute)
    if (!hour && !minute) {
      if (required) revert()
      else onChange('')
      return
    }
    const hourNumber = Number(hour)
    const minuteNumber = minute === '' ? NaN : Number(minute)
    if (hourNumber >= 1 && hourNumber <= 12 && minuteNumber >= 0 && minuteNumber <= 59) {
      onChange(clockOf(hourNumber, minuteNumber, nextPeriod))
      return
    }
    revert()
  }

  return (
    <View style={styles.compact}>
      <TextInput
        value={hourText}
        onChangeText={(text) => {
          const next = hourDigits(text)
          setHourText(next)
          if (next && minuteText.length === 2) finish(next, minuteText, period)
        }}
        onBlur={() => finish(hourText, minuteText, period)}
        selectTextOnFocus
        keyboardType="number-pad"
        placeholder="5"
        accessibilityLabel={label}
        placeholderTextColor={placeholder}
        style={[styles.compactHour, { color: ink }]}
      />
      <Text style={[styles.compactColon, { color: ink }]}>:</Text>
      <TextInput
        value={minuteText}
        onChangeText={(text) => {
          const next = minuteDigits(text)
          setMinuteText(next)
          // Saved as soon as it is complete, so sending straight from this box keeps the time.
          if (hourText && next.length === 2) finish(hourText, next, period)
        }}
        onBlur={() => finish(hourText, minuteText, period)}
        selectTextOnFocus
        keyboardType="number-pad"
        placeholder="00"
        accessibilityLabel={label}
        placeholderTextColor={placeholder}
        style={[styles.compactMinute, { color: ink }]}
      />
      <Pressable
        hitSlop={6}
        onPress={() => {
          const next = period === 'AM' ? 'PM' : 'AM'
          setPeriod(next)
          if (hourText) finish(hourText, minuteText, next)
        }}
        style={styles.compactPeriod}>
        <Text style={[styles.compactPeriodText, { color: ink }]}>{period}</Text>
      </Pressable>
    </View>
  )
}

/**
 * A box hands over its time when it loses focus. This closes the keyboard first and then saves,
 * so a time still being typed is saved too.
 */
export function useSaveAfterTyping(save: () => void) {
  const latest = useRef(save)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    latest.current = save
  })
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])
  return () => {
    if (timer.current) return
    Keyboard.dismiss()
    timer.current = setTimeout(() => {
      timer.current = null
      latest.current()
    }, 120)
  }
}

/** Azan and jamat for the five prayers. Maghrib azan is set as minutes after sunset. */
export function PrayerTimeFields({
  timings,
  onTime,
  maghribOffset,
  onMaghribOffset,
}: {
  timings: MosqueTimings
  onTime: (prayer: PrayerName, slot: 'azan' | 'jamat', next: string) => void
  /** Digits as typed, or empty. */
  maghribOffset: string
  onMaghribOffset: (next: string) => void
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t, prayerName, formatClock } = useLanguage()
  const box = (prayer: PrayerName, slot: 'azan' | 'jamat') => (
    <View style={styles.slotCell}>
      <CompactTime
        value={timings[prayer][slot]}
        periodHint={prayer === 'Fajr' ? 'AM' : 'PM'}
        label={t('admin.slotA11y', { name: prayerName(prayer), slot: t(slot === 'azan' ? 'mosque.azan' : 'mosque.jamat') })}
        onChange={(next) => onTime(prayer, slot, next)}
      />
    </View>
  )
  return (
    <View>
      <View style={styles.slotRow}>
        <View style={styles.slotName} />
        <Text style={styles.slotHead}>{t('mosque.azan')}</Text>
        <Text style={styles.slotHead}>{t('mosque.jamat')}</Text>
      </View>
      {CLOCK_PRAYERS.map((prayer) => (
        <View key={prayer} style={styles.slotRow}>
          <Text style={styles.slotName}>{prayerName(prayer)}</Text>
          {box(prayer, 'azan')}
          {box(prayer, 'jamat')}
        </View>
      ))}
      <View style={styles.slotRow}>
        <Text style={styles.slotName}>{prayerName('Maghrib')}</Text>
        <View style={[styles.slotCell, styles.offsetCell]}>
          <TextInput
            value={maghribOffset}
            onChangeText={(text) => {
              const digits = text.replace(/\D/g, '').slice(0, 2)
              onMaghribOffset(digits === '' ? '' : String(Math.min(45, Number(digits))))
            }}
            selectTextOnFocus
            keyboardType="number-pad"
            placeholder="5"
            placeholderTextColor={mode === 'dark' ? '#8F9BC0' : '#9AA3AE'}
            accessibilityLabel={`${prayerName('Maghrib')}, ${t('addMosque.maghribAfter')}`}
            style={styles.offsetInput}
          />
          <Text style={styles.offsetUnit}>{t('addMosque.maghribAfter')}</Text>
        </View>
        {box('Maghrib', 'jamat')}
      </View>
      <Text style={styles.hint}>
        {maghribOffset === '' && timings.Maghrib.azan
          ? t('addMosque.maghribClock', { time: formatClock(timings.Maghrib.azan) })
          : t('addMosque.maghribHint')}
      </Text>
    </View>
  )
}

/** Azan, khutbah and namaz for each Juma, with buttons to add and remove one. */
export function JumaTimeFields({
  sessions,
  onChange,
  max,
}: {
  sessions: JumaSession[]
  onChange: (update: (prev: JumaSession[]) => JumaSession[]) => void
  max?: number
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t, prayerName } = useLanguage()
  const ink = inkColor(mode)
  return (
    <View>
      {sessions.map((session, index) => {
        const label = sessions.length > 1 ? `${prayerName('Juma')} ${index + 1}` : prayerName('Juma')
        return (
          <View key={index} style={[styles.jumaBlock, index > 0 && styles.jumaBlockBorder]}>
            <View style={styles.jumaHead}>
              <Text style={styles.jumaName}>{label}</Text>
              {sessions.length > 1 ? (
                <Pressable
                  onPress={() => onChange((prev) => prev.filter((_, i) => i !== index))}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={t('addMosque.removeJuma', { name: label })}
                  style={styles.jumaRemove}>
                  <Ionicons name="close" size={16} color={ink} />
                </Pressable>
              ) : null}
            </View>
            <View style={styles.jumaCells}>
              {JUMA_PARTS.map((part) => {
                const head = part === 'azan' ? t('mosque.azan') : part === 'khutba' ? t('mosque.khutbah') : t('mosque.namaz')
                return (
                  <View key={part} style={styles.jumaCell}>
                    <Text style={styles.jumaCellHead}>{head}</Text>
                    <CompactTime
                      value={session[part]}
                      periodHint="PM"
                      label={t('admin.slotA11y', { name: label, slot: head })}
                      onChange={(next) => onChange((prev) => prev.map((s, i) => (i === index ? { ...s, [part]: next } : s)))}
                    />
                  </View>
                )
              })}
            </View>
          </View>
        )
      })}
      {max == null || sessions.length < max ? (
        <Pressable
          onPress={() => onChange((prev) => [...prev, { azan: '', khutba: '', namaz: '' }])}
          accessibilityRole="button"
          style={styles.jumaAdd}>
          <Ionicons name="add" size={16} color={ink} />
          <Text style={styles.jumaAddText}>{t('addMosque.addJuma')}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const ink = inkColor(mode)
  const muted = dark ? '#BDC7E3' : '#5A6676'
  const line = dark ? '#27304E' : '#E3E8EF'
  return {
    hint: { fontFamily: 'Figtree_500Medium', fontSize: 12, color: muted, lineHeight: 17, marginHorizontal: 4, marginTop: 4 },
    slotRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 5 },
    slotName: { width: 64, fontFamily: 'Figtree_700Bold', fontSize: 13, color: ink },
    slotCell: { flex: 1 },
    slotHead: {
      flex: 1,
      fontFamily: 'Figtree_700Bold',
      fontSize: 11,
      letterSpacing: 0.4,
      textTransform: 'uppercase',
      color: muted,
    },
    compact: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      height: 36,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: line,
      backgroundColor: dark ? '#0F152A' : '#F7F5F1',
      paddingLeft: 6,
    },
    compactHour: { width: 26, padding: 0, textAlign: 'center', fontFamily: 'Figtree_700Bold', fontSize: 15 },
    compactMinute: { width: 26, padding: 0, textAlign: 'center', fontFamily: 'Figtree_700Bold', fontSize: 15 },
    compactColon: { fontFamily: 'Figtree_700Bold', fontSize: 15 },
    compactPeriod: { paddingHorizontal: 7, paddingVertical: 8 },
    compactPeriodText: { fontFamily: 'Figtree_700Bold', fontSize: 12 },
    offsetCell: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
    offsetInput: {
      color: ink,
      width: 42,
      height: 36,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: line,
      backgroundColor: dark ? '#0F152A' : '#F7F5F1',
      textAlign: 'center',
      fontFamily: 'Figtree_700Bold',
      fontSize: 15,
      paddingVertical: 0,
    },
    offsetUnit: { flex: 1, fontFamily: 'Figtree_600SemiBold', fontSize: 11, color: muted, lineHeight: 13 },
    jumaName: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: ink },
    jumaBlock: { paddingVertical: 8 },
    jumaBlockBorder: { borderTopWidth: 1, borderTopColor: line },
    jumaHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 28 },
    jumaRemove: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? '#1E2745' : '#EFECE6' },
    // Three times in a row; on a narrow phone the last one moves to the next line.
    jumaCells: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 8, marginTop: 6 },
    jumaCell: { gap: 4 },
    jumaCellHead: { fontFamily: 'Figtree_700Bold', fontSize: 10.5, letterSpacing: 0.6, textTransform: 'uppercase', color: muted },
    jumaAdd: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: 6,
      marginBottom: 8,
      paddingVertical: 8,
      paddingHorizontal: 14,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: line,
    },
    jumaAddText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: ink },
  }
})
