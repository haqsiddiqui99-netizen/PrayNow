import { Ionicons } from '@expo/vector-icons'
import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Linking, Pressable, Switch, Text, TextInput, View } from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { DonateSheet } from '@/src/components/DonateSheet'
import type { DonationSetup } from '@/src/components/MosqueDonationDetails'
import { NeedProgress } from '@/src/components/NeedProgress'
import { emptyUntil, NeedUntilField, readUntil, untilFrom, type NeedUntil } from '@/src/components/NeedUntilField'
import { useSaveAfterTyping } from '@/src/components/PrayerTimeFields'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { useEventWhen } from '@/src/hooks/useMosqueEvents'
import { needEnded, refreshOpenNeeds, useLiveNeeds } from '@/src/hooks/useOpenNeeds'
import type { TranslationKey } from '@/src/i18n/translations'
import {
  createNeed,
  deleteNeed,
  fetchManagerNeeds,
  fetchMosqueNeeds,
  updateNeed,
  type MosqueNeed,
  type NeedKind,
} from '@/src/services/api'
import { onlyDigits } from '@/src/utils/donation'

const F = {
  medium: 'Figtree_500Medium',
  semi: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
  display: 'Newsreader_600SemiBold',
} as const

const KINDS: { id: NeedKind; label: TranslationKey; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'volunteers', label: 'needs.kindVolunteers', icon: 'people-outline' },
  { id: 'fundraising', label: 'needs.kindFundraising', icon: 'heart-outline' },
  { id: 'items', label: 'needs.kindItems', icon: 'cube-outline' },
  { id: 'other', label: 'needs.kindOther', icon: 'hand-left-outline' },
]
export const needKind = (id: NeedKind) => KINDS.find((k) => k.id === id) ?? KINDS[3]

/** Opens a need's link in the browser; only https links are ever stored. */
export function openNeedLink(link: string) {
  if (!/^https:\/\//i.test(link)) return
  void Linking.openURL(link)
}

/** "How you can help" on the mosque page. Renders nothing when the mosque has no open needs. */
export function MosqueNeedsSection({ mosqueId, mosqueName }: { mosqueId: string; mosqueName: string }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t } = useLanguage()
  const when = useEventWhen()
  const [loaded, setLoaded] = useState<MosqueNeed[]>([])
  const needs = useLiveNeeds(loaded)
  const [giving, setGiving] = useState<MosqueNeed | null>(null)
  const ink = mode === 'dark' ? '#EEF1FA' : '#0F1F2E'

  useEffect(() => {
    let alive = true
    fetchMosqueNeeds(mosqueId)
      .then((list) => alive && setLoaded(list))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [mosqueId])

  if (!needs.length && !giving) return null

  return (
    <View style={styles.card}>
      <Text style={styles.kicker}>{t('needs.title')}</Text>
      {needs.map((need) => {
        const kind = needKind(need.kind)
        return (
          <View key={need.id} style={styles.item}>
            <View style={styles.icon}>
              <Ionicons name={kind.icon} size={15} color={ink} />
            </View>
            <View style={styles.copy}>
              <Text style={styles.kind}>{t(kind.label)}</Text>
              <Text style={styles.name}>{need.title}</Text>
              {need.endsAt ? <Text style={styles.kind}>{t('needs.untilAt', { when: when(new Date(need.endsAt)) })}</Text> : null}
              {need.details ? <Text style={styles.details}>{need.details}</Text> : null}
              <NeedProgress need={need} />
              {need.canDonate ? (
                <Pressable onPress={() => setGiving(need)} accessibilityRole="button" style={[styles.linkBtn, styles.giveBtn]}>
                  <Text style={[styles.linkText, styles.giveText]}>{t('needs.donate')}</Text>
                </Pressable>
              ) : need.link ? (
                <Pressable onPress={() => openNeedLink(need.link)} accessibilityRole="link" style={styles.linkBtn}>
                  <Text style={styles.linkText}>{need.kind === 'fundraising' ? t('needs.donate') : t('needs.openLink')}</Text>
                  <Ionicons name="open-outline" size={13} color={ink} />
                </Pressable>
              ) : null}
            </View>
          </View>
        )
      })}
      {needs.some((need) => need.link && !need.canDonate) ? <Text style={styles.footnote}>{t('needs.footnote')}</Text> : null}
      {giving ? (
        <DonateSheet mosqueId={mosqueId} mosqueName={mosqueName} needId={giving.id} needTitle={giving.title} onClose={() => setGiving(null)} />
      ) : null}
    </View>
  )
}

/** Mosque admin panel: add, close, reopen and remove needs, and set until when each one shows. */
export function MosqueNeedsManager({ mosqueId, donationSetup }: { mosqueId: string; donationSetup: DonationSetup }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t, digits } = useLanguage()
  const when = useEventWhen()
  const dark = mode === 'dark'
  const ink = dark ? '#EEF1FA' : '#0F1F2E'
  const muted = dark ? '#BDC7E3' : '#5A6676'

  const [needs, setNeeds] = useState<MosqueNeed[]>([])
  // Redraws the list when one ends, so it shows as ended.
  useLiveNeeds(needs)
  const [kind, setKind] = useState<NeedKind>('volunteers')
  const [title, setTitle] = useState('')
  const [details, setDetails] = useState('')
  const [target, setTarget] = useState('')
  const [until, setUntil] = useState<NeedUntil>(emptyUntil)
  /** The need whose end time is being changed. */
  const [editing, setEditing] = useState<{ id: string; until: NeedUntil } | null>(null)
  const [editError, setEditError] = useState('')
  const [notify, setNotify] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const refresh = useCallback(async () => {
    try {
      setNeeds(await fetchManagerNeeds(mosqueId))
    } catch {}
  }, [mosqueId])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const add = async () => {
    if (!title.trim()) {
      setMessage(t('needs.needTitle'))
      return
    }
    const end = readUntil(until)
    if ('error' in end) {
      setMessage(t(end.error))
      return
    }
    setBusy(true)
    setMessage('')
    try {
      const { notified } = await createNeed(mosqueId, { notify, kind, title: title.trim(), details: details.trim(), targetAmount: kind === 'fundraising' ? Number(target) || null : null, endsAt: end.endsAt })
      setTitle('')
      setDetails('')
      setTarget('')
      setUntil(emptyUntil())
      setNotify(true)
      showToast(notified ? digits(t('needs.addedTold', { count: notified })) : t('needs.added'), 'checkmark-circle')
      await refresh()
      void refreshOpenNeeds(true)
    } catch (e) {
      setMessage(e instanceof Error ? e.message : t('needs.saveFail'))
    } finally {
      setBusy(false)
    }
  }

  const saveUntil = async () => {
    if (!editing || busy) return
    const end = readUntil(editing.until)
    if ('error' in end) {
      setEditError(t(end.error))
      return
    }
    setBusy(true)
    setEditError('')
    try {
      await updateNeed(mosqueId, editing.id, { endsAt: end.endsAt, status: 'open' })
      setEditing(null)
      await refresh()
      void refreshOpenNeeds(true)
    } catch (e) {
      setEditError(e instanceof Error ? e.message : t('needs.saveFail'))
    } finally {
      setBusy(false)
    }
  }

  const editUntil = (need: MosqueNeed) => {
    setEditError('')
    setEditing((now) => (now?.id === need.id ? null : { id: need.id, until: untilFrom(need.endsAt) }))
  }

  // The time box hands over its time when it loses focus, so both buttons wait for that.
  const onAdd = useSaveAfterTyping(() => void add())
  const onSaveUntil = useSaveAfterTyping(() => void saveUntil())

  const setStatus = async (need: MosqueNeed, status: 'open' | 'closed') => {
    try {
      await updateNeed(mosqueId, need.id, { status })
      setEditing(null)
      await refresh()
      void refreshOpenNeeds(true)
    } catch (e) {
      setMessage(e instanceof Error ? e.message : t('needs.saveFail'))
    }
  }

  const remove = async (need: MosqueNeed) => {
    try {
      await deleteNeed(mosqueId, need.id)
      await refresh()
      void refreshOpenNeeds(true)
    } catch (e) {
      setMessage(e instanceof Error ? e.message : t('needs.saveFail'))
    }
  }

  return (
    <View>
      <Text style={styles.title}>{t('needs.manageTitle')}</Text>
      <Text style={styles.sub}>{t('needs.manageSub')}</Text>

      {needs.map((need) => {
        const ended = needEnded(need)
        const open = need.status === 'open' && !ended
        const changing = editing?.id === need.id
        return (
          <View key={need.id} style={styles.entry}>
          <View style={[styles.row, !open && !changing && styles.dim]}>
            <View style={styles.icon}>
              <Ionicons name={needKind(need.kind).icon} size={15} color={ink} />
            </View>
            <View style={styles.copy}>
              <Text style={styles.name} numberOfLines={1}>
                {need.title}
              </Text>
              <Text style={styles.kind}>{open ? t(needKind(need.kind).label) : t(ended ? 'needs.ended' : 'needs.closed')}</Text>
              {open ? (
                <Pressable onPress={() => editUntil(need)} hitSlop={6} accessibilityRole="button" accessibilityState={{ expanded: changing }} style={styles.untilBtn}>
                  <Ionicons name="time-outline" size={13} color={ink} />
                  <Text style={styles.untilText}>{need.endsAt ? t('needs.untilAt', { when: when(new Date(need.endsAt)) }) : t('needs.setUntil')}</Text>
                  <Ionicons name="pencil" size={11} color={muted} />
                </Pressable>
              ) : null}
              <NeedProgress need={need} />
            </View>
            <Pressable
              onPress={() => (ended ? editUntil(need) : void setStatus(need, open ? 'closed' : 'open'))}
              accessibilityRole="button"
              style={styles.smallBtn}>
              <Text style={styles.smallText}>{open ? t('needs.close') : t('needs.reopen')}</Text>
            </Pressable>
            <Pressable hitSlop={8} onPress={() => void remove(need)} accessibilityRole="button" accessibilityLabel={t('common.delete')}>
              <Ionicons name="trash-outline" size={17} color="#C2321F" />
            </Pressable>
          </View>
          {editing && changing ? (
            <View style={styles.editBox}>
              <NeedUntilField value={editing.until} onChange={(next) => setEditing((now) => now && { ...now, until: next(now.until) })} />
              <View style={styles.editRow}>
                <Pressable onPress={onSaveUntil} disabled={busy} accessibilityRole="button" style={[styles.smallBtn, styles.giveBtn, busy && styles.dim]}>
                  <Text style={[styles.smallText, styles.giveText]}>{t('needs.saveUntil')}</Text>
                </Pressable>
                <Pressable onPress={() => setEditing(null)} accessibilityRole="button" style={styles.smallBtn}>
                  <Text style={styles.smallText}>{t('userMenu.deleteCancel')}</Text>
                </Pressable>
              </View>
              {editError ? <Text style={styles.note}>{editError}</Text> : null}
            </View>
          ) : null}
          </View>
        )
      })}

      <View style={[styles.chips, styles.chipsGap]}>
        {KINDS.map((k) => (
          <Pressable
            key={k.id}
            onPress={() => setKind(k.id)}
            accessibilityRole="radio"
            accessibilityState={{ selected: kind === k.id }}
            style={[styles.chip, kind === k.id && styles.chipOn]}>
            <Ionicons name={k.icon} size={14} color={kind === k.id ? (dark ? '#0F1F2E' : '#FFFFFF') : ink} />
            <Text style={[styles.chipText, kind === k.id && styles.chipTextOn]}>{t(k.label)}</Text>
          </Pressable>
        ))}
      </View>
      <TextInput
        style={styles.input}
        value={title}
        onChangeText={setTitle}
        placeholder={t('needs.titlePh')}
        placeholderTextColor={muted}
        maxLength={160}
      />
      <TextInput
        style={[styles.input, styles.inputMulti]}
        value={details}
        onChangeText={setDetails}
        placeholder={t('needs.detailsPh')}
        placeholderTextColor={muted}
        multiline
        maxLength={1000}
      />
      {kind === 'fundraising' ? (
        <>
          <TextInput
            style={styles.input}
            value={target}
            onChangeText={(text) => setTarget(onlyDigits(text, 9))}
            placeholder={t('donate.target')}
            accessibilityLabel={t('donate.target')}
            placeholderTextColor={muted}
            keyboardType="number-pad"
          />
          <View style={styles.payNote}>
            <Ionicons name={donationSetup === 'live' ? 'checkmark-circle-outline' : 'information-circle-outline'} size={16} color={ink} />
            <Text style={styles.payNoteText}>
              {donationSetup === 'live' ? t('donate.usesDetails') : donationSetup === 'waiting' ? t('donate.waitingOk') : t('donate.needDetails')}
            </Text>
          </View>
        </>
      ) : null}
      <NeedUntilField value={until} onChange={(next) => setUntil(next)} />
      <View style={styles.notify}>
        <View style={styles.copy}>
          <Text style={styles.name}>{t('needs.notify')}</Text>
          <Text style={styles.details}>{t('needs.notifyHint')}</Text>
        </View>
        <Switch
          value={notify}
          onValueChange={setNotify}
          accessibilityLabel={t('needs.notify')}
          trackColor={{ false: dark ? '#33406A' : '#D5DBE3', true: ink }}
          thumbColor={dark && notify ? '#141B31' : '#FFFFFF'}
        />
      </View>
      <Pressable style={[styles.addBtn, busy && styles.dim]} disabled={busy} onPress={onAdd}>
        {busy ? (
          <ActivityIndicator color={dark ? '#0F1F2E' : '#FFFFFF'} />
        ) : (
          <>
            <Ionicons name="add" size={17} color={dark ? '#0F1F2E' : '#FFFFFF'} />
            <Text style={styles.addText}>{t('needs.add')}</Text>
          </>
        )}
      </Pressable>
      {message ? <Text style={styles.note}>{message}</Text> : null}
    </View>
  )
}

const useStyles = makeStyles(({ mode, colors }) => {
  const dark = mode === 'dark'
  const ink = dark ? '#EEF1FA' : '#0F1F2E'
  const muted = dark ? '#BDC7E3' : '#5A6676'
  const chip = dark ? '#1E2745' : '#EEF1F6'
  const line = dark ? 'rgba(255,255,255,0.08)' : 'rgba(15,31,46,0.09)'
  return {
    card: { backgroundColor: colors.surface2, borderRadius: 18, padding: 14, borderWidth: 1, borderColor: colors.border, gap: 12 },
    kicker: { fontFamily: F.bold, fontSize: 11, letterSpacing: 0.7, textTransform: 'uppercase', color: muted },
    item: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    icon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: chip },
    copy: { flex: 1, minWidth: 0, gap: 2 },
    kind: { fontFamily: F.semi, fontSize: 11.5, color: muted },
    name: { fontFamily: F.bold, fontSize: 14, color: ink },
    details: { fontFamily: F.medium, fontSize: 12.5, lineHeight: 17, color: muted },
    linkBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 5,
      marginTop: 6,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 999,
      backgroundColor: chip,
    },
    linkText: { fontFamily: F.bold, fontSize: 12.5, color: ink },
    giveBtn: { backgroundColor: ink },
    giveText: { color: dark ? '#0F1F2E' : '#FFFFFF' },
    payNote: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14, backgroundColor: dark ? '#3D3420' : '#FBF2DF' },
    notify: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14, paddingHorizontal: 4 },
    payNoteText: { flex: 1, fontFamily: F.semi, fontSize: 12.5, lineHeight: 17, color: ink },
    footnote: { fontFamily: F.medium, fontSize: 11, lineHeight: 15, color: muted },
    title: { fontFamily: F.display, fontSize: 21, lineHeight: 25, color: ink, letterSpacing: -0.3 },
    sub: { fontFamily: F.medium, fontSize: 12, lineHeight: 16, color: muted, marginTop: 2, marginBottom: 6 },
    entry: { borderBottomWidth: 1, borderBottomColor: line },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
    untilBtn: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5, marginTop: 2 },
    untilText: { flexShrink: 1, fontFamily: F.semi, fontSize: 12.5, color: ink },
    editBox: { paddingBottom: 14 },
    editRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
    smallBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: chip },
    smallText: { fontFamily: F.semi, fontSize: 12, color: ink },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chipsGap: { marginTop: 12 },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: chip },
    chipOn: { backgroundColor: ink },
    chipText: { fontFamily: F.semi, fontSize: 13, color: ink },
    chipTextOn: { color: dark ? '#0F1F2E' : '#FFFFFF' },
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
    note: { fontFamily: F.semi, fontSize: 12.5, lineHeight: 17, color: ink, marginTop: 10 },
  }
})
