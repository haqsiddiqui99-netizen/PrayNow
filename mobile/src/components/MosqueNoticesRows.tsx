import { useState } from 'react'
import { LayoutAnimation, Pressable, Text, View } from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { FacilityChecklist } from '@/src/components/FacilityChecklist'
import { JanazaBanner } from '@/src/components/JanazaBanner'
import { MosqueNeedsBox } from '@/src/components/MosqueNeedsBox'
import { PanelRow, PanelRowIcon } from '@/src/components/PanelRow'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles } from '@/src/context/ThemeContext'
import { useJanaza } from '@/src/hooks/useJanaza'
import { useEventWhen } from '@/src/hooks/useMosqueEvents'
import { useOpenNeeds } from '@/src/hooks/useOpenNeeds'
import { hideNotice, showNotices, useHiddenNotices } from '@/src/store/hiddenNotices'
import type { Mosque } from '@/src/types'
import { cardFacilities } from '@/src/utils/facilities'
import { janazaTimeLine } from '@/src/utils/share'

const toggleWith = (set: (fn: (open: boolean) => boolean) => void) => () => {
  LayoutAnimation.configureNext(LayoutAnimation.create(260, 'easeInEaseOut', 'opacity'))
  set((open) => !open)
}

/**
 * "Notices" row on the Home mosque card: janaza prayers and help needs, closed by default. The closed
 * row still shows how many there are and the next janaza time. Renders nothing when there are none.
 * Each notice can be hidden, for this person only; the mosque's own page still shows everything.
 */
export function MosqueNoticesRow({ mosque, showNeeds = true }: { mosque: Mosque; showNeeds?: boolean }) {
  const styles = useStyles()
  const lang = useLanguage()
  const { t, digits, mosqueName } = lang
  const when = useEventWhen()
  const hidden = useHiddenNotices()
  const allJanaza = useJanaza(mosque.id)
  const openNeeds = useOpenNeeds(mosque.id)
  const allNeeds = showNeeds ? openNeeds : []
  const janaza = allJanaza.filter((j) => !hidden.has(j.id))
  const needs = allNeeds.filter((need) => !hidden.has(need.id))
  const hiddenHere = [...allJanaza, ...allNeeds].map((notice) => notice.id).filter((id) => hidden.has(id))
  const [open, setOpen] = useState(false)
  const count = janaza.length + needs.length
  if (!count && !hiddenHere.length) return null

  const hide = (id: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.create(260, 'easeInEaseOut', 'opacity'))
    hideNotice(id)
    showToast(t('notices.hidden'), 'eye-off-outline', { label: t('notices.undo'), onPress: () => showNotices([id]) })
  }
  const showHidden = () => {
    LayoutAnimation.configureNext(LayoutAnimation.create(260, 'easeInEaseOut', 'opacity'))
    showNotices(hiddenHere)
    setOpen(true)
  }
  const hiddenLine = t('notices.hiddenCount', { count: digits(String(hiddenHere.length)) })

  if (!count) {
    return <PanelRow leading={<PanelRowIcon name="notifications-outline" />} title={t('notices.title')} sub={hiddenLine} onToggle={showHidden} />
  }

  const parts: string[] = []
  if (janaza[0]) parts.push(`${t('janaza.title')}, ${janazaTimeLine(lang, janaza[0], when(new Date(janaza[0].prayerAt)))}`)
  if (janaza.length > 1) parts.push(t('notices.moreJanaza', { count: digits(String(janaza.length - 1)) }))
  if (needs.length) parts.push(needs.length === 1 ? t('notices.needOne') : t('notices.needs', { count: digits(String(needs.length)) }))

  return (
    <PanelRow
      leading={<PanelRowIcon name="notifications-outline" />}
      title={t('notices.title')}
      badge={digits(String(count))}
      sub={parts.join(' · ')}
      open={open}
      onToggle={toggleWith(setOpen)}>
      <View style={styles.stack}>
        <JanazaBanner mosque={mosque} inset={false} hidden={hidden} onHide={hide} />
        {needs.length ? (
          <MosqueNeedsBox mosqueId={mosque.id} mosqueName={mosqueName(mosque)} needs={needs} onHide={hide} inset={false} />
        ) : null}
        {hiddenHere.length ? (
          <Pressable
            onPress={(event) => {
              event.stopPropagation?.()
              showHidden()
            }}
            hitSlop={8}
            accessibilityRole="button"
            style={({ pressed }) => [styles.hiddenLine, pressed && styles.pressed]}>
            <Text style={styles.hiddenText}>{hiddenLine}</Text>
          </Pressable>
        ) : null}
      </View>
    </PanelRow>
  )
}

/** "Facilities" row on the Home mosque card: how many are available, opening to the full checklist. */
export function MosqueFacilitiesRow({ mosque, capacity }: { mosque: Mosque; /** Already written, e.g. "150 capacity". Empty when unknown. */ capacity: string }) {
  const { t, digits } = useLanguage()
  const [open, setOpen] = useState(false)
  const list = cardFacilities(mosque.facilities)
  const have = list.filter((item) => item.available).length
  const summary = list.length
    ? t('notices.facilitiesHave', { have: digits(String(have)), total: digits(String(list.length)) })
    : t('mosque.facilitiesEmpty')
  const sub = [summary, capacity].filter(Boolean).join(' · ')
  const icon = <PanelRowIcon name="business-outline" />

  if (!list.length) return <PanelRow leading={icon} title={t('filter.facilities')} sub={sub} />
  return (
    <PanelRow leading={icon} title={t('filter.facilities')} sub={sub} open={open} onToggle={toggleWith(setOpen)}>
      <FacilityChecklist facilities={mosque.facilities} capacity="" bare />
    </PanelRow>
  )
}

const useStyles = makeStyles(({ colors }) => ({
  stack: { gap: 10 },
  hiddenLine: { alignSelf: 'center', paddingVertical: 4 },
  hiddenText: { fontFamily: 'Figtree_600SemiBold', fontSize: 12.5, color: colors.textSecondary },
  pressed: { opacity: 0.7 },
}))

