import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { ActivityIndicator, Linking, Pressable, Text, TextInput, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { refreshClasses, useClasses, useClassText } from '@/src/hooks/useClasses'
import { askForPlace, cancelPlace, type MosqueClass, type MyClassRequest } from '@/src/services/classes'
import type { Mosque } from '@/src/types'
import { confirmAction } from '@/src/utils/confirm'
import { onlyDigits } from '@/src/utils/donation'

const STATUS = { waiting: 'class.waiting', accepted: 'class.accepted', declined: 'class.declined' } as const

/** Classes on a mosque's own page. Nothing when the mosque added none. */
export function MosqueClassesCard({ mosque }: { mosque: Mosque }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t } = useLanguage()
  const { classes, mine, setMine, signedIn } = useClasses()
  const here = (classes ?? []).filter((item) => item.mosqueId === String(mosque.id))
  if (!here.length) return null
  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t('class.atMosque')}</Text>
      {here.map((item) => (
        <View key={item.id} style={styles.part}>
          <ClassItem item={item} mine={mine} onMine={setMine} signedIn={signedIn} />
        </View>
      ))}
      {mosque.phone ? (
        <Pressable
          onPress={() => void Linking.openURL(`tel:${mosque.phone.replace(/[^\d+]/g, '')}`).catch(() => {})}
          accessibilityRole="link"
          style={styles.soft}>
          <Ionicons name="call-outline" size={16} color={paperColors(mode).ink} />
          <Text style={styles.softText}>{t('class.call')}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

/** One class, and asking for a place in it. Only that mosque's admins see who asked. */
export function ClassItem({
  item,
  mine,
  onMine,
  signedIn,
}: {
  item: MosqueClass
  mine: MyClassRequest[]
  onMine: (rows: MyClassRequest[]) => void
  signedIn: boolean
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const router = useRouter()
  const { t, digits } = useLanguage()
  const { who, when, fee } = useClassText()(item)
  const [open, setOpen] = useState(false)
  const [forMe, setForMe] = useState(false)
  const [age, setAge] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const either = item.audience === 'everyone'
  const child = either ? !forMe : item.audience !== 'women' && item.audience !== 'men'
  const rows = mine.filter((row) => row.classId === item.id)
  // A grown-up has one place; a parent can ask for each child.
  const canAsk = !item.full && (either || child || !rows.length)

  const run = async (work: () => Promise<MyClassRequest[]>) => {
    setBusy(true)
    setError('')
    try {
      onMine(await work())
      setOpen(false)
      setAge('')
      setNote('')
    } catch (e) {
      setError(e instanceof Error ? e.message : t('auth.failed'))
      void refreshClasses()
    } finally {
      setBusy(false)
    }
  }
  const send = () => {
    if (child && !Number(age)) return setError(t('class.needAge'))
    void run(() => askForPlace(item.id, child ? Number(age) : 0, note.trim()))
  }
  const cancel = async (id: string) => {
    if (await confirmAction(t('class.cancel'), t('class.cancelAsk'), t('class.cancel'), t('itikaf.keep'))) await run(() => cancelPlace(id))
  }

  return (
    <View>
      <View style={styles.between}>
        <Text style={styles.name}>{t(`class.kind.${item.kind}`)}</Text>
        <Text style={[styles.tag, item.full ? styles.tagFull : styles.tagGood]}>{t(item.full ? 'class.full' : 'class.open')}</Text>
      </View>
      <Text style={styles.line}>{who}</Text>
      <Text style={styles.line}>{when}</Text>
      <Text style={styles.line}>{fee}</Text>
      {item.note ? <Text style={styles.sub}>{item.note}</Text> : null}

      {rows.map((row) => (
        <View key={row.id} style={styles.mine}>
          <Text style={styles.status}>
            {[row.age ? t('class.childAge', { age: digits(row.age) }) : t('class.me'), t(STATUS[row.status])].join(' · ')}
          </Text>
          {row.status !== 'declined' ? (
            <Pressable onPress={() => void cancel(row.id)} disabled={busy} hitSlop={8} accessibilityRole="button">
              <Text style={styles.link}>{t('class.cancel')}</Text>
            </Pressable>
          ) : null}
        </View>
      ))}

      {open && canAsk ? (
        <>
          {either ? (
            <View style={styles.chips} accessibilityRole="radiogroup">
              {[false, true].map((value) => (
                <Pressable
                  key={String(value)}
                  onPress={() => setForMe(value)}
                  accessibilityRole="radio"
                  aria-checked={forMe === value}
                  style={[styles.chip, forMe === value && styles.chipOn]}>
                  <Text style={[styles.chipText, forMe === value && styles.chipTextOn]}>{t(value ? 'class.me' : 'class.myChild')}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {child ? (
            <TextInput
              style={styles.input}
              value={age}
              onChangeText={(text) => {
                setAge(onlyDigits(text, 2))
                setError('')
              }}
              keyboardType="number-pad"
              placeholder={t('class.agePh')}
              placeholderTextColor={paper.muted}
              accessibilityLabel={t('class.agePh')}
            />
          ) : null}
          <TextInput
            style={styles.input}
            value={note}
            onChangeText={setNote}
            placeholder={t('class.notePh')}
            placeholderTextColor={paper.muted}
            maxLength={200}
            multiline
          />
          <Text style={styles.sub}>{t('class.privacy')}</Text>
          <Pressable onPress={send} disabled={busy} accessibilityRole="button" style={[styles.main, busy && styles.dim]}>
            {busy ? <ActivityIndicator color={paper.onInk} /> : <Text style={styles.mainText}>{t('class.send')}</Text>}
          </Pressable>
          <Pressable onPress={() => setOpen(false)} disabled={busy} accessibilityRole="button" style={styles.plain}>
            <Text style={styles.softText}>{t('admin.cancel')}</Text>
          </Pressable>
        </>
      ) : canAsk ? (
        <Pressable
          onPress={() => (signedIn ? setOpen(true) : router.push('/login'))}
          accessibilityRole="button"
          style={rows.length ? styles.soft : styles.main}>
          <Text style={rows.length ? styles.softText : styles.mainText}>
            {t(!signedIn ? 'class.signIn' : rows.length ? 'class.askMore' : 'class.ask')}
          </Text>
        </Pressable>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    card: { backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, borderRadius: 20, padding: 16 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 21, color: paper.ink },
    part: { borderTopWidth: 1, borderTopColor: paper.line, marginTop: 12, paddingTop: 12 },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    name: { ...bold, flexShrink: 1, fontSize: 15.5, color: paper.ink },
    line: { ...med, fontSize: 14, lineHeight: 20, color: paper.ink, marginTop: 2 },
    sub: { ...med, fontSize: 13, lineHeight: 18, color: paper.muted, marginTop: 6 },
    tag: { ...bold, fontSize: 12, paddingHorizontal: 11, paddingVertical: 4, borderRadius: 999, overflow: 'hidden' },
    tagGood: { backgroundColor: dark ? '#17382F' : '#E3EFEA', color: dark ? '#9FE0C8' : '#1B5E52' },
    tagFull: { backgroundColor: paper.chip, color: paper.muted },
    mine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 10 },
    status: { ...bold, flex: 1, fontSize: 14, lineHeight: 20, color: paper.ink },
    link: { ...bold, fontSize: 13.5, color: paper.muted, textDecorationLine: 'underline' },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
    chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 15, borderRadius: 999, backgroundColor: paper.chip },
    chipOn: { backgroundColor: paper.ink },
    chipText: { ...bold, fontSize: 13.5, color: paper.ink },
    chipTextOn: { color: paper.onInk },
    input: { ...med, fontSize: 14, color: paper.ink, backgroundColor: paper.chip, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, marginTop: 10 },
    main: { alignItems: 'center', justifyContent: 'center', minHeight: 46, borderRadius: 999, backgroundColor: paper.ink, marginTop: 12 },
    mainText: { ...bold, fontSize: 14.5, color: paper.onInk },
    soft: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', minHeight: 44, borderRadius: 999, backgroundColor: paper.chip, marginTop: 12 },
    softText: { ...bold, fontSize: 14, color: paper.ink },
    plain: { alignItems: 'center', justifyContent: 'center', minHeight: 42 },
    dim: { opacity: 0.6 },
    error: { ...med, fontSize: 13, lineHeight: 18, color: dark ? '#FF9A8F' : '#8C1D18', marginTop: 8 },
  }
})
