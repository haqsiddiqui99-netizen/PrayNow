import { Ionicons } from '@expo/vector-icons'
import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native'
import { CompactTime, useSaveAfterTyping } from '@/src/components/PrayerTimeFields'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { EID_KIND, jamatMinutes, publishEid, useEid, useEidDay } from '@/src/hooks/useEid'
import { saveEidTimes } from '@/src/services/eid'
import { confirmAction } from '@/src/utils/confirm'

const MAX_JAMATS = 6
const FIRST_JAMAT = '7:00 AM'

/** An hour after the last one, but never past the morning. */
function nextJamat(jamats: string[]): string {
  const at = Math.min(11 * 60 + 45, Math.max(...jamats.map(jamatMinutes)) + 60)
  return `${Math.floor(at / 60)}:${String(at % 60).padStart(2, '0')} AM`
}

/** Lets a mosque add its Eid jamats. Shows only in the days around Eid, inside the box the page gives it. */
export function EidTimesManager({ mosqueId, Box }: { mosqueId: string; Box: ComponentType<{ children: ReactNode }> }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t } = useLanguage()
  const eidDay = useEidDay()
  const { eid, times } = useEid()
  const saved = times.find((row) => row.mosqueId === String(mosqueId))
  const [jamats, setJamats] = useState([FIRST_JAMAT])
  const [elsewhere, setElsewhere] = useState(false)
  const [place, setPlace] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null)

  // Fills the form with what is saved, and again only when that changes, so a refresh never wipes typing.
  const savedText = JSON.stringify(saved ?? null)
  useEffect(() => {
    const row = JSON.parse(savedText) as typeof saved | null
    setJamats(row ? row.jamats : [FIRST_JAMAT])
    setElsewhere(Boolean(row?.place))
    setPlace(row?.place ?? '')
    setNote(row?.note ?? '')
  }, [savedText, mosqueId])

  const send = async (list: string[]) => {
    if (!eid) return
    if (list.length && elsewhere && !place.trim()) {
      setMessage({ text: t('eid.needPlace'), bad: true })
      return
    }
    setBusy(true)
    setMessage(null)
    try {
      const result = await saveEidTimes(mosqueId, { key: eid.key, jamats: list, place: elsewhere ? place.trim() : '', note: note.trim() })
      publishEid(result)
      setMessage({ text: result.notified ? t('eid.savedTold', { count: result.notified }) : t('eid.saved'), bad: false })
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : t('auth.failed'), bad: true })
    } finally {
      setBusy(false)
    }
  }
  // A time still being typed counts too.
  const save = useSaveAfterTyping(() => void send(jamats))

  const remove = async () => {
    if (await confirmAction(t('eid.remove'), t('eid.removeAsk'), t('eid.remove'), t('admin.cancel'))) await send([])
  }

  if (!eid) return null
  return (
    <Box>
      <Text style={styles.title}>{t('eid.manage')}</Text>
      <Text style={styles.sub}>
        {t(EID_KIND[eid.kind])} · {eid.confirmed ? eidDay(eid.date) : t('eid.moon', { day: eidDay(eid.date) })}
      </Text>

      {jamats.map((time, i) => (
        <View key={i} style={styles.row}>
          <Text style={styles.rowText}>{t('eid.jamatNo', { n: i + 1 })}</Text>
          <CompactTime
            required
            periodHint="AM"
            label={t('eid.jamatNo', { n: i + 1 })}
            value={time}
            onChange={(next) => setJamats((list) => list.map((old, at) => (at === i ? next : old)))}
          />
          {jamats.length > 1 ? (
            <Pressable
              hitSlop={8}
              onPress={() => setJamats((list) => list.filter((_, at) => at !== i))}
              accessibilityRole="button"
              accessibilityLabel={t('eid.removeJamat', { n: i + 1 })}>
              <Ionicons name="close-circle-outline" size={20} color={paper.muted} />
            </Pressable>
          ) : null}
        </View>
      ))}
      {jamats.length < MAX_JAMATS ? (
        <Pressable onPress={() => setJamats((list) => [...list, nextJamat(list)])} accessibilityRole="button" style={styles.add}>
          <Ionicons name="add" size={17} color={paper.ink} />
          <Text style={styles.addText}>{t('eid.addJamat')}</Text>
        </Pressable>
      ) : null}

      <View style={styles.chips} accessibilityRole="radiogroup">
        {[false, true].map((value) => (
          <Pressable
            key={String(value)}
            onPress={() => setElsewhere(value)}
            accessibilityRole="radio"
            aria-checked={elsewhere === value}
            style={[styles.chip, elsewhere === value && styles.chipOn]}>
            <Text style={[styles.chipText, elsewhere === value && styles.chipTextOn]}>{t(value ? 'eid.otherPlace' : 'eid.atMosque')}</Text>
          </Pressable>
        ))}
      </View>
      {elsewhere ? (
        <TextInput
          style={styles.input}
          value={place}
          onChangeText={setPlace}
          placeholder={t('janaza.placePh')}
          placeholderTextColor={paper.muted}
          maxLength={160}
        />
      ) : null}
      <TextInput
        style={styles.input}
        value={note}
        onChangeText={setNote}
        placeholder={t('eid.notePh')}
        placeholderTextColor={paper.muted}
        maxLength={300}
        multiline
      />

      <Pressable style={[styles.save, busy && styles.dim]} disabled={busy} onPress={save} accessibilityRole="button">
        {busy ? <ActivityIndicator color={paper.onInk} /> : <Text style={styles.saveText}>{t('eid.save')}</Text>}
      </Pressable>
      {saved ? (
        <Pressable onPress={() => void remove()} disabled={busy} accessibilityRole="button" style={styles.remove}>
          <Text style={styles.removeText}>{t('eid.remove')}</Text>
        </Pressable>
      ) : null}
      {message ? <Text style={[styles.message, message.bad && styles.bad]}>{message.text}</Text> : null}
    </Box>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  const danger = mode === 'dark' ? '#FF9A8F' : '#8C1D18'
  return {
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 21, lineHeight: 25, color: paper.ink, letterSpacing: -0.3 },
    sub: { ...med, fontSize: 12.5, lineHeight: 17, color: paper.muted, marginTop: 2, marginBottom: 8 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52 },
    rowText: { ...med, flex: 1, fontSize: 14.5, color: paper.ink },
    add: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', minHeight: 40 },
    addText: { ...bold, fontSize: 14, color: paper.ink },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
    chip: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, backgroundColor: paper.chip },
    chipOn: { backgroundColor: paper.ink },
    chipText: { ...bold, fontSize: 13, color: paper.ink },
    chipTextOn: { color: paper.onInk },
    input: { ...med, fontSize: 14, color: paper.ink, backgroundColor: paper.chip, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, marginTop: 10 },
    save: { alignItems: 'center', justifyContent: 'center', minHeight: 46, borderRadius: 23, backgroundColor: paper.ink, marginTop: 14 },
    saveText: { ...bold, fontSize: 15, color: paper.onInk },
    dim: { opacity: 0.6 },
    remove: { alignItems: 'center', justifyContent: 'center', minHeight: 40, marginTop: 4 },
    removeText: { ...bold, fontSize: 13.5, color: danger },
    message: { ...med, fontSize: 13, lineHeight: 18, color: paper.ink, marginTop: 8 },
    bad: { color: danger },
  }
})
