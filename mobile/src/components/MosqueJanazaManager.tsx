import { Ionicons } from '@expo/vector-icons'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { CompactTime, useSaveAfterTyping } from '@/src/components/PrayerTimeFields'
import { useLanguage } from '@/src/context/LanguageContext'
import { getCityPrayerConfig } from '@/src/config/cityPrayerConfig'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { refreshJanaza, useJanaza } from '@/src/hooks/useJanaza'
import { useEventWhen } from '@/src/hooks/useMosqueEvents'
import { deleteJanaza, postJanaza, remindJanaza, type MosqueJanaza } from '@/src/services/api'
import type { Mosque, PrayerName } from '@/src/types'
import { confirmAction } from '@/src/utils/confirm'
import { formatMinutesAsTime } from '@/src/utils/prayerSchedule'
import { janazaTimeLine } from '@/src/utils/share'

const F = {
  medium: 'Figtree_500Medium',
  semi: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
  display: 'Newsreader_600SemiBold',
} as const

const PRAYERS: PrayerName[] = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']
/** A janaza "after Asr" counts as this many minutes after the jamaat starts. */
const AFTER_JAMAAT_MIN = 10
/** A janaza "before Asr" starts this many minutes before the jamaat. */
const BEFORE_JAMAAT_MIN = 15
/** Without a jamaat time at this mosque, guess the jamaat this long after the city's prayer time starts. */
const JAMAAT_AFTER_START_MIN = 20

/** The server allows one reminder per janaza in this time, so followers aren't bothered. */
const REMIND_EVERY_MS = 10 * 60 * 1000

/** Time left before the next reminder can be sent; 0 when it can be sent now. */
const remindWaitMs = (j: MosqueJanaza) =>
  j.remindedAt ? Math.max(0, new Date(j.remindedAt).getTime() + REMIND_EVERY_MS - Date.now()) : 0

type Mode = 'after' | 'before' | 'exact'
const MODES: Mode[] = ['after', 'before', 'exact']

function minutesOf(clock: string): number | null {
  const match = clock.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i)
  if (!match) return null
  let hours = Number(match[1])
  const period = match[3]?.toUpperCase()
  if (period === 'PM' && hours !== 12) hours += 12
  if (period === 'AM' && hours === 12) hours = 0
  return hours * 60 + Number(match[2])
}

function atMinutes(minutes: number, dayOffset: number): Date {
  const date = new Date()
  date.setDate(date.getDate() + dayOffset)
  date.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0)
  return date
}

/** A starting time for the form. The admin can always change it, so a mosque without saved times still works. */
function suggestedMinutes(mosque: Mosque, mode: Mode, prayer: PrayerName): number {
  if (mode === 'exact') {
    const now = new Date()
    // An hour from now, on the next quarter hour.
    return Math.ceil((now.getHours() * 60 + now.getMinutes() + 60) / 15) * 15
  }
  const saved = minutesOf(mosque.timings?.[prayer]?.jamat || '')
  const start = minutesOf(getCityPrayerConfig().prayerSchedule.find((p) => p.name === prayer)?.start || '')
  const jamaat = saved ?? (start === null ? 12 * 60 : start + JAMAAT_AFTER_START_MIN)
  return mode === 'after' ? jamaat + AFTER_JAMAAT_MIN : jamaat - BEFORE_JAMAAT_MIN
}

/** Lets a mosque admin announce a janaza; followers get a notification straight away. */
export function MosqueJanazaManager({ mosque }: { mosque: Mosque }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t, prayerName, digits } = useLanguage()
  const when = useEventWhen()
  const active = useJanaza(mosque.id)
  const dark = mode === 'dark'
  const ink = dark ? '#EEF1FA' : '#0F1F2E'
  const muted = dark ? '#BDC7E3' : '#5A6676'

  const [name, setName] = useState('')
  const [community, setCommunity] = useState('')
  const [anchor, setAnchor] = useState<Mode>('after')
  // Opens on the next prayer still to come today.
  const [prayer, setPrayer] = useState<PrayerName>(() => {
    const now = new Date()
    const nowMin = now.getHours() * 60 + now.getMinutes()
    return PRAYERS.find((p) => suggestedMinutes(mosque, 'after', p) > nowMin) ?? 'Isha'
  })
  /** Set once the admin changes the suggested time. */
  const [ownTime, setOwnTime] = useState<string | null>(null)
  const time = ownTime ?? formatMinutesAsTime(suggestedMinutes(mosque, anchor, prayer))
  const [dayOffset, setDayOffset] = useState(0)
  const [elsewhere, setElsewhere] = useState(false)
  const [place, setPlace] = useState('')
  const [failed, setFailed] = useState(false)
  const [burial, setBurial] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  /** The janaza a reminder is being sent for. */
  const [reminding, setReminding] = useState<string | null>(null)
  // Counts the minutes down, and turns the button back on when the wait is over.
  const [, tick] = useState(0)
  const waiting = active.some((j) => remindWaitMs(j) > 0)
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => tick((n) => n + 1), 15000)
    return () => clearInterval(timer)
  }, [waiting])

  const prayerAt = (): Date | null => {
    const minutes = minutesOf(time)
    return minutes === null ? null : atMinutes(minutes, dayOffset)
  }

  const post = async () => {
    setFailed(true)
    const at = prayerAt()
    if (!at) {
      setMessage(t('janaza.needTime'))
      return
    }
    if (at.getTime() < Date.now() - 30 * 60 * 1000) {
      setMessage(t('janaza.past'))
      return
    }
    if (elsewhere && !place.trim()) {
      setMessage(t('janaza.needPlace'))
      return
    }
    setBusy(true)
    setMessage('')
    try {
      const { notified } = await postJanaza(mosque.id, {
        deceasedName: name.trim(),
        community: community.trim(),
        afterPrayer: anchor === 'after' ? prayer : null,
        beforePrayer: anchor === 'before' ? prayer : null,
        prayerAt: at.toISOString(),
        clock: time,
        tomorrow: dayOffset === 1,
        prayerPlace: elsewhere ? place.trim() : '',
        burial: burial.trim(),
        note: note.trim(),
      })
      setFailed(false)
      setName('')
      setCommunity('')
      setPlace('')
      setElsewhere(false)
      setOwnTime(null)
      setBurial('')
      setNote('')
      setMessage(t('janaza.posted', { count: digits(notified) }))
      await refreshJanaza(true)
    } catch (e) {
      setMessage(e instanceof Error ? e.message : t('janaza.postFail'))
    } finally {
      setBusy(false)
    }
  }

  // A time still being typed counts too.
  const postAfterTyping = useSaveAfterTyping(() => void post())

  const timeLine = (j: MosqueJanaza) => janazaTimeLine({ t, prayerName }, j, when(new Date(j.prayerAt)))

  const remove = async (j: MosqueJanaza) => {
    const which = [j.deceasedName, timeLine(j)].filter(Boolean).join('\n')
    if (!(await confirmAction(t('janaza.removeAsk'), `${which}\n\n${t('janaza.removeBody')}`, t('common.delete'), t('mosque.cancel')))) return
    setFailed(true)
    setMessage('')
    try {
      await deleteJanaza(mosque.id, j.id)
      await refreshJanaza(true)
    } catch (e) {
      setMessage(e instanceof Error ? e.message : t('janaza.postFail'))
    }
  }

  const remind = async (j: MosqueJanaza) => {
    if (reminding) return
    setReminding(j.id)
    const at = new Date(j.prayerAt)
    try {
      const { notified } = await remindJanaza(mosque.id, j.id, {
        clock: formatMinutesAsTime(at.getHours() * 60 + at.getMinutes()),
        tomorrow: at.toDateString() === atMinutes(0, 1).toDateString(),
      })
      showToast(t('janaza.remindSent', { count: digits(notified) }), 'alarm-outline')
      await refreshJanaza(true)
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('janaza.postFail'), 'cloud-offline-outline')
    } finally {
      setReminding(null)
    }
  }

  const remindButton = (j: MosqueJanaza) => {
    // The prayer has started; a reminder would come too late.
    if (new Date(j.prayerAt).getTime() <= Date.now()) return null
    const wait = remindWaitMs(j)
    const done = wait > 0
    const sending = reminding === j.id
    return (
      <Pressable
        onPress={() => void remind(j)}
        disabled={done || sending}
        accessibilityRole="button"
        accessibilityState={{ disabled: done || sending }}
        style={({ pressed }) => [styles.remind, (done || sending || pressed) && styles.dim]}>
        <Ionicons name={done ? 'time-outline' : 'notifications-outline'} size={14} color={ink} />
        <Text style={styles.remindText}>
          {done ? t('janaza.remindWait', { min: digits(Math.ceil(wait / 60000)) }) : t('janaza.remind')}
        </Text>
      </Pressable>
    )
  }

  return (
    <View>
      <Text style={styles.title}>{t('janaza.manageTitle')}</Text>
      <Text style={styles.sub}>{t('janaza.manageSub')}</Text>

      {active.map((j) => (
        <View key={j.id} style={styles.item}>
          <View style={styles.icon}>
            <Ionicons name="flower-outline" size={15} color={ink} />
          </View>
          <View style={styles.main}>
            <View style={styles.copy}>
              <Text style={styles.name} numberOfLines={1}>
                {j.deceasedName || t('janaza.title')}
              </Text>
              <Text style={styles.when} numberOfLines={1}>
                {timeLine(j)}
                {j.prayerPlace ? ` · ${j.prayerPlace}` : ''}
              </Text>
              {j.reminderCount ? (
                <Text style={styles.count} numberOfLines={1}>
                  {t('janaza.remindCount', { count: digits(j.reminderCount) })}
                </Text>
              ) : null}
            </View>
            {remindButton(j)}
          </View>
          <Pressable
            hitSlop={8}
            onPress={() => void remove(j)}
            accessibilityRole="button"
            accessibilityLabel={t('janaza.remove')}>
            <Ionicons name="trash-outline" size={17} color="#C2321F" />
          </Pressable>
        </View>
      ))}

      <TextInput
        style={styles.input}
        value={name}
        onChangeText={setName}
        placeholder={t('janaza.namePh')}
        placeholderTextColor={muted}
        maxLength={160}
      />
      <TextInput
        style={styles.input}
        value={community}
        onChangeText={setCommunity}
        placeholder={t('janaza.communityPh')}
        placeholderTextColor={muted}
        maxLength={160}
      />

      <Text style={styles.label}>{t('janaza.day')}</Text>
      <View style={styles.chips}>
        {[0, 1].map((offset) => (
          <Pressable
            key={offset}
            onPress={() => setDayOffset(offset)}
            accessibilityRole="radio"
            accessibilityState={{ selected: dayOffset === offset }}
            style={[styles.chip, dayOffset === offset && styles.chipOn]}>
            <Text style={[styles.chipText, dayOffset === offset && styles.chipTextOn]}>
              {offset === 0 ? t('cal.today') : t('cal.tomorrow')}
            </Text>
          </Pressable>
        ))}
      </View>

      <Text style={styles.label}>{t('janaza.when')}</Text>
      <View style={[styles.chips, styles.wrapChips]}>
        {MODES.map((m) => (
          <Pressable
            key={m}
            onPress={() => {
              setAnchor(m)
              setOwnTime(null)
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected: anchor === m }}
            style={[styles.chip, anchor === m && styles.chipOn]}>
            <Text style={[styles.chipText, anchor === m && styles.chipTextOn]}>
              {m === 'after' ? t('janaza.modeAfter') : m === 'before' ? t('janaza.modeBefore') : t('janaza.modeExact')}
            </Text>
          </Pressable>
        ))}
      </View>
      {anchor !== 'exact' ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.prayerRow}
          contentContainerStyle={styles.chips}>
          {PRAYERS.map((p) => (
            <Pressable
              key={p}
              onPress={() => {
                setPrayer(p)
                setOwnTime(null)
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: prayer === p }}
              style={[styles.chip, prayer === p && styles.chipOn]}>
              <Text style={[styles.chipText, prayer === p && styles.chipTextOn]}>
                {t(anchor === 'after' ? 'janaza.afterChip' : 'janaza.beforeChip', { prayer: prayerName(p) })}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      <View style={styles.timeField}>
        <CompactTime
          value={time}
          periodHint="PM"
          label={t('mevent.time')}
          required
          // Leaving the box unchanged keeps the suggested time a suggestion.
          onChange={(next) => {
            if (next !== time) setOwnTime(next)
          }}
        />
      </View>
      {anchor !== 'exact' ? <Text style={styles.hint}>{t('janaza.timeHint')}</Text> : null}

      <Text style={styles.label}>{t('janaza.placeLabel')}</Text>
      <View style={[styles.chips, styles.wrapChips]}>
        {[false, true].map((other) => (
          <Pressable
            key={String(other)}
            onPress={() => setElsewhere(other)}
            accessibilityRole="radio"
            accessibilityState={{ selected: elsewhere === other }}
            style={[styles.chip, elsewhere === other && styles.chipOn]}>
            <Text style={[styles.chipText, elsewhere === other && styles.chipTextOn]}>
              {other ? t('janaza.otherPlace') : t('janaza.thisMosque')}
            </Text>
          </Pressable>
        ))}
      </View>
      {elsewhere ? (
        <TextInput
          style={styles.input}
          value={place}
          onChangeText={setPlace}
          placeholder={t('janaza.placePh')}
          placeholderTextColor={muted}
          maxLength={255}
        />
      ) : null}

      <Text style={styles.label}>{t('janaza.burialLabel')}</Text>
      <TextInput
        style={[styles.input, styles.underLabel]}
        value={burial}
        onChangeText={setBurial}
        placeholder={t('janaza.optional')}
        accessibilityLabel={t('janaza.burialLabel')}
        placeholderTextColor={muted}
        maxLength={255}
      />
      <TextInput
        style={[styles.input, styles.inputMulti]}
        value={note}
        onChangeText={setNote}
        placeholder={t('janaza.notePh')}
        placeholderTextColor={muted}
        multiline
        maxLength={1000}
      />

      <Pressable style={[styles.addBtn, busy && styles.dim]} disabled={busy} onPress={postAfterTyping}>
        {busy ? (
          <ActivityIndicator color={dark ? '#0F1F2E' : '#FFFFFF'} />
        ) : (
          <>
            <Ionicons name="paper-plane" size={16} color={dark ? '#0F1F2E' : '#FFFFFF'} />
            <Text style={styles.addText}>{t('janaza.post')}</Text>
          </>
        )}
      </Pressable>
      {message ? <Text style={[styles.note, failed && styles.noteBad]}>{message}</Text> : null}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const ink = dark ? '#EEF1FA' : '#0F1F2E'
  const muted = dark ? '#BDC7E3' : '#5A6676'
  const chip = dark ? '#1E2745' : '#EEF1F6'
  const line = dark ? 'rgba(255,255,255,0.08)' : 'rgba(15,31,46,0.09)'
  return {
    title: { fontFamily: F.display, fontSize: 21, lineHeight: 25, color: ink, letterSpacing: -0.3 },
    sub: { fontFamily: F.medium, fontSize: 12, lineHeight: 16, color: muted, marginTop: 2, marginBottom: 6 },
    item: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: line },
    icon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: chip },
    // The button goes under the text when both don't fit on one line.
    main: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    copy: { flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0 },
    remind: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: chip },
    count: { fontFamily: F.semi, fontSize: 12, color: ink, marginTop: 2 },
    remindText: { fontFamily: F.bold, fontSize: 12.5, color: ink },
    name: { fontFamily: F.bold, fontSize: 14, color: ink },
    when: { fontFamily: F.semi, fontSize: 12, color: muted, marginTop: 1 },
    input: {
      marginTop: 10,
      paddingHorizontal: 14,
      paddingVertical: 11,
      borderRadius: 14,
      backgroundColor: chip,
      fontFamily: F.medium,
      fontSize: 14,
      color: ink,
    },
    inputMulti: { minHeight: 60, textAlignVertical: 'top' },
    label: { fontFamily: F.bold, fontSize: 11, letterSpacing: 0.7, textTransform: 'uppercase', color: muted, marginTop: 14, marginBottom: 8 },
    chips: { flexDirection: 'row', gap: 8 },
    chip: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999, backgroundColor: chip },
    chipOn: { backgroundColor: ink },
    chipText: { fontFamily: F.semi, fontSize: 13, color: ink },
    chipTextOn: { color: dark ? '#0F1F2E' : '#FFFFFF' },
    timeField: { marginTop: 10, flexDirection: 'row' },
    addBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      height: 46,
      marginTop: 16,
      borderRadius: 23,
      backgroundColor: ink,
    },
    addText: { fontFamily: F.bold, fontSize: 15, color: dark ? '#0F1F2E' : '#FFFFFF' },
    dim: { opacity: 0.6 },
    noteBad: { color: dark ? '#FF8A7A' : '#C2321F' },
    prayerRow: { marginTop: 8 },
    wrapChips: { flexWrap: 'wrap' },
    underLabel: { marginTop: 0 },
    hint: { fontFamily: F.medium, fontSize: 12, lineHeight: 16, color: muted, marginTop: 6 },
    note: { fontFamily: F.semi, fontSize: 12.5, lineHeight: 17, color: ink, marginTop: 10 },
  }
})
