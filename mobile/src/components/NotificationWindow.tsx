import { Ionicons } from '@expo/vector-icons'
import { useEffect, useState, type ReactNode } from 'react'
import { Modal, Pressable, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { AnnouncementNote } from '@/src/components/AnnouncementNote'
import { DonateSheet } from '@/src/components/DonateSheet'
import { needKind, openNeedLink } from '@/src/components/MosqueNeeds'
import { JanazaNoticeFooter } from '@/src/components/JanazaNoticeFooter'
import { NeedProgress } from '@/src/components/NeedProgress'
import { LOOKS, OTHER } from '@/src/components/NotificationPopup'
import { VoiceNotePlayer } from '@/src/components/VoiceNotePlayer'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { useMosqueLive } from '@/src/hooks/useLiveAzanSession'
import { useEventWhen, useMosqueEvents } from '@/src/hooks/useMosqueEvents'
import { refreshOpenNeeds, useOpenNeeds } from '@/src/hooks/useOpenNeeds'
import type { TranslationKey } from '@/src/i18n/translations'
import { fetchMosques, type AppNotification, type MosqueNeed } from '@/src/services/api'
import { loadMosqueEvents } from '@/src/services/mosqueEvents'
import type { Mosque, PrayerName } from '@/src/types'
import { getJumaSessions } from '@/src/utils/jumaTimings'
import type { BarItem } from '@/src/utils/notificationBar'
import { TYPE_LABEL } from '@/src/utils/notificationRoute'
import { scriptTextStyle } from '@/src/utils/scriptText'
import { janazaMessage, janazaTimeLine, shareToWhatsApp } from '@/src/utils/share'

type Icon = keyof typeof Ionicons.glyphMap

const PRAYERS: PrayerName[] = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']

type Props = {
  item: BarItem
  /** Its inbox entry. Missing for a reminder, and for a push until the inbox has loaded. */
  entry: AppNotification | null
  hasPage: boolean
  onOpenPage: () => void
  onListen: () => void
  onDelete: () => Promise<void>
  onChanged: () => Promise<void>
  onClose: () => void
}

/** One notification with everything known about it. Stays open until the user closes it. */
export function NotificationWindow({ item, entry, hasPage, onOpenPage, onListen, onDelete, onChanged, onClose }: Props) {
  const styles = useStyles()
  const { mode } = useTheme()
  const dark = mode === 'dark'
  const paper = paperColors(mode)
  const lang = useLanguage()
  const { t, language, placeName } = lang
  const insets = useSafeAreaInsets()
  const when = useEventWhen()
  const onAir = useMosqueLive(item.mosqueId ?? '')
  const need = useNeed(item)
  const [giving, setGiving] = useState<MosqueNeed | null>(null)

  const look = LOOKS[item.type] ?? OTHER
  const mosque = placeName(entry?.mosqueName || item.mosqueName)
  const janaza = item.janaza ?? entry?.janaza ?? null
  const live = onAir && (item.type === 'azan_alert' || (item.type === 'live_announcement' && !entry?.announcement))
  const label = t((TYPE_LABEL as Record<string, TranslationKey | undefined>)[item.type] ?? 'more.notifications')
  const big = (text: string) => <Text style={[styles.title, scriptTextStyle(21, language)]}>{text}</Text>

  if (giving) {
    return <DonateSheet mosqueId={giving.mosqueId} mosqueName={mosque} needId={giving.id} needTitle={giving.title} onClose={onClose} />
  }

  const at = janaza ? when(new Date(janaza.prayerAt)) : ''
  let details: ReactNode
  if (janaza) {
    details = (
      <>
        {janaza.deceasedName ? big(janaza.deceasedName) : null}
        <View style={styles.facts}>
          {janaza.community ? <Fact icon="people-outline" label={t('janaza.community')} value={janaza.community} /> : null}
          <Fact icon="time-outline" label={t('inbox.namazTime')} value={janazaTimeLine(lang, janaza, at)} />
          <Fact icon="business-outline" label={t('janaza.placeLabel')} value={janaza.prayerPlace || mosque} />
          {janaza.burial ? <Fact icon="location-outline" label={t('janaza.burialLabel')} value={janaza.burial} /> : null}
          {janaza.note ? <Fact icon="document-text-outline" label={t('inbox.moreInfo')} value={janaza.note} /> : null}
        </View>
      </>
    )
  } else if (need) {
    details = (
      <>
        {big(need.title)}
        <Text style={styles.kind}>{t(needKind(need.kind).label)}</Text>
        <NeedProgress need={need} />
        {need.details ? <Text style={styles.body}>{need.details}</Text> : null}
      </>
    )
  } else {
    const note = entry?.announcement ? (
      <AnnouncementNote item={entry} onChanged={onChanged} />
    ) : entry?.voiceNotePath ? (
      <VoiceNotePlayer source={entry.voiceNotePath} />
    ) : null
    const text = entry?.announcement || (entry?.voiceNotePath && item.body === 'Voice note') ? '' : item.body
    details = (
      <>
        {big(item.title)}
        {item.type === 'announcement' && item.refId && item.mosqueId ? (
          <EventDetails mosqueId={item.mosqueId} eventId={item.refId} text={text} />
        ) : item.type === 'timings' && item.mosqueId ? (
          <TimesTable mosqueId={item.mosqueId} text={text} />
        ) : text && text !== item.title ? (
          <Text style={styles.body}>{text}</Text>
        ) : null}
        {note}
      </>
    )
  }

  const toMosque = item.mosqueId !== null && !['request', 'correction', 'receipt', 'donation', 'pay_details'].includes(item.type)
  const main: { label: string; icon: Icon; onPress: () => void; red?: boolean } | null = live
    ? { label: t('inbox.popupListen'), icon: 'radio', onPress: onListen, red: true }
    : janaza
      ? { label: t('inbox.share'), icon: 'logo-whatsapp', onPress: () => void shareToWhatsApp(janazaMessage(lang, janaza, at)) }
      : need?.canDonate
        ? { label: t('needs.donate'), icon: 'heart', onPress: () => setGiving(need) }
        : need?.link
          ? { label: t('needs.openLink'), icon: 'open-outline', onPress: () => openNeedLink(need.link) }
          : null

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.backdrop, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
        <Pressable style={styles.dismiss} onPress={onClose} accessibilityLabel={t('common.close')} />
        <View style={styles.window} accessibilityViewIsModal>
          <View style={styles.head}>
            <View style={[styles.icon, { backgroundColor: dark ? look.tintDark : look.tint }]}>
              <Ionicons name={look.icon} size={20} color={dark ? look.colorDark : look.color} />
            </View>
            <View style={styles.headText}>
              <Text style={styles.label}>{label}</Text>
              {mosque ? (
                <Text style={styles.sub} numberOfLines={2}>
                  {mosque}
                </Text>
              ) : null}
              {entry ? <Text style={styles.sub}>{when(new Date(entry.createdAt))}</Text> : null}
            </View>
            {/* A janaza and an announcement have "Remove" below. */}
            {entry && entry.type !== 'janaza' && !entry.announcement ? (
              <Pressable onPress={() => void onDelete()} hitSlop={6} accessibilityRole="button" accessibilityLabel={t('ann.remove')} style={styles.close}>
                <Ionicons name="trash-outline" size={17} color={paper.ink} />
              </Pressable>
            ) : null}
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('common.close')} style={styles.close}>
              <Ionicons name="close" size={19} color={paper.ink} />
            </Pressable>
          </View>
          <ScrollView bounces={false} style={styles.scroll} contentContainerStyle={styles.content}>
            {details}
            {entry?.type === 'janaza' ? <JanazaNoticeFooter id={entry.id} onChanged={onChanged} /> : null}
          </ScrollView>
          {main || hasPage ? (
            <View style={styles.buttons}>
              {main ? (
                <Pressable
                  onPress={main.onPress}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.button, main.red && styles.buttonRed, pressed && styles.pressed]}>
                  <Ionicons name={main.icon} size={16} color={main.red ? '#FFFFFF' : paper.onAccent} />
                  <Text style={[styles.buttonText, main.red && styles.buttonTextRed]}>{main.label}</Text>
                </Pressable>
              ) : null}
              {hasPage ? (
                <Pressable
                  onPress={onOpenPage}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.button, main && styles.buttonSoft, pressed && styles.pressed]}>
                  <Text style={[styles.buttonText, main && styles.buttonTextSoft]}>{t(toMosque ? 'inbox.openMosque' : 'inbox.openPage')}</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  )
}

/** The open need a notification is about; null when it was closed, and for every other notification. */
function useNeed(item: BarItem): MosqueNeed | null {
  const wanted = item.type === 'need' ? item.refId : null
  const needs = useOpenNeeds(item.mosqueId ?? '')
  const need = wanted ? needs.find((n) => n.id === wanted) ?? null : null
  const missing = wanted !== null && !need
  useEffect(() => {
    // It can be newer than the list the app has.
    if (missing) void refreshOpenNeeds(true)
  }, [missing])
  return need
}

function Fact({ icon, label, value }: { icon: Icon; label: string; value: string }) {
  const styles = useStyles()
  const { mode } = useTheme()
  return (
    <View style={styles.fact} accessible>
      <Ionicons name={icon} size={18} color={paperColors(mode).muted} style={styles.factIcon} />
      <View style={styles.factText}>
        <Text style={styles.factLabel}>{label}</Text>
        <Text style={styles.factValue}>{value}</Text>
      </View>
    </View>
  )
}

/** When a class, talk or iftar takes place. Only its text once it is over. */
function EventDetails({ mosqueId, eventId, text }: { mosqueId: string; eventId: string; text: string }) {
  const styles = useStyles()
  const { t } = useLanguage()
  const when = useEventWhen()
  const event = useMosqueEvents(mosqueId).upcoming.find((e) => e.event.id === eventId)
  const missing = !event
  useEffect(() => {
    // It can be newer than the list the app has.
    if (missing) void loadMosqueEvents(true)
  }, [missing])
  const about = event ? event.event.details : text
  return (
    <>
      {about ? <Text style={styles.body}>{about}</Text> : null}
      {event ? (
        <View style={styles.facts}>
          <Fact icon="time-outline" label={t('inbox.eventWhen')} value={when(event.next)} />
        </View>
      ) : null}
    </>
  )
}

/** The mosque's times as they are now; the notification's own text when they can't be loaded. */
function TimesTable({ mosqueId, text }: { mosqueId: string; text: string }) {
  const styles = useStyles()
  const { t, digits, prayerName } = useLanguage()
  const [mosque, setMosque] = useState<Mosque | null>(null)

  useEffect(() => {
    let gone = false
    fetchMosques()
      .then((list) => {
        if (!gone) setMosque(list.find((m) => String(m.id) === mosqueId) ?? null)
      })
      .catch(() => {})
    return () => {
      gone = true
    }
  }, [mosqueId])

  if (!mosque?.timings) return text ? <Text style={styles.body}>{text}</Text> : null

  const clock = (value?: string) =>
    value?.trim() ? digits(value.trim().replace(/\s*AM$/i, ` ${t('time.am')}`).replace(/\s*PM$/i, ` ${t('time.pm')}`)) : '\u2014'
  const juma = getJumaSessions(mosque.jumaTimings, '').filter((s) => s.azan || s.namaz)
  const rows = [
    ...PRAYERS.map((name) => ({ name: prayerName(name), azan: mosque.timings[name]?.azan, namaz: mosque.timings[name]?.jamat })),
    ...juma.map((s, i) => ({ name: `${prayerName('Juma')}${juma.length > 1 ? ` ${digits(i + 1)}` : ''}`, azan: s.azan, namaz: s.namaz })),
  ]
  return (
    <View style={styles.facts}>
      <View style={styles.time}>
        <Text style={styles.timeName} />
        <Text style={styles.timeHead}>{t('mosque.azan')}</Text>
        <Text style={styles.timeHead}>{t('mosque.namaz')}</Text>
      </View>
      {rows.map((row) => (
        <View key={row.name} style={[styles.time, styles.timeRow]} accessible>
          <Text style={styles.timeName}>{row.name}</Text>
          <Text style={styles.timeValue}>{clock(row.azan)}</Text>
          <Text style={styles.timeValue}>{clock(row.namaz)}</Text>
        </View>
      ))}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, backgroundColor: 'rgba(6,14,20,0.5)' },
    dismiss: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    window: {
      width: '100%',
      maxWidth: 420,
      maxHeight: '100%',
      flexShrink: 1,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: paper.line,
      backgroundColor: paper.card,
      overflow: 'hidden',
    },
    head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12 },
    icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
    headText: { flex: 1, minWidth: 0, gap: 1 },
    label: { fontFamily: 'Figtree_700Bold', fontSize: 15, lineHeight: 20, color: paper.ink },
    sub: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 17, color: paper.muted },
    close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    scroll: { flexGrow: 0, flexShrink: 1 },
    content: { paddingHorizontal: 18, paddingBottom: 18 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 21, lineHeight: 28, color: paper.ink },
    kind: { fontFamily: 'Figtree_600SemiBold', fontSize: 13, lineHeight: 18, color: paper.muted, marginTop: 2 },
    body: { fontFamily: 'Figtree_500Medium', fontSize: 14.5, lineHeight: 21, color: paper.ink, marginTop: 8 },
    facts: { marginTop: 10 },
    fact: { flexDirection: 'row', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: paper.line },
    factIcon: { marginTop: 2 },
    factText: { flex: 1, minWidth: 0, gap: 1 },
    factLabel: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 17, color: paper.muted },
    factValue: { fontFamily: 'Figtree_600SemiBold', fontSize: 14.5, lineHeight: 20, color: paper.ink },
    time: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
    timeRow: { paddingVertical: 9, borderTopWidth: 1, borderTopColor: paper.line },
    timeName: { flex: 1, minWidth: 0, fontFamily: 'Figtree_700Bold', fontSize: 14, color: paper.ink },
    timeHead: { width: 82, textAlign: 'center', fontFamily: 'Figtree_600SemiBold', fontSize: 12, color: paper.muted },
    timeValue: { width: 82, textAlign: 'center', fontFamily: 'Figtree_600SemiBold', fontSize: 13.5, color: paper.ink },
    buttons: { flexDirection: 'row', gap: 10, paddingHorizontal: 18, paddingVertical: 14, borderTopWidth: 1, borderTopColor: paper.line },
    button: {
      flex: 1,
      minHeight: 46,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      paddingHorizontal: 12,
      borderRadius: 999,
      backgroundColor: paper.accent,
    },
    buttonRed: { backgroundColor: '#D2331F' },
    buttonSoft: { backgroundColor: paper.chip },
    buttonText: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: paper.onAccent, textAlign: 'center' },
    buttonTextRed: { color: '#FFFFFF' },
    buttonTextSoft: { color: paper.ink },
    pressed: { opacity: 0.75 },
  }
})
