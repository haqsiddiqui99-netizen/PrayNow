import { Ionicons } from '@expo/vector-icons'
import { useState } from 'react'
import { Pressable, Text, View, type GestureResponderEvent } from 'react-native'
import { DonateSheet } from '@/src/components/DonateSheet'
import { needKind, openNeedLink } from '@/src/components/MosqueNeeds'
import { HideNoticeButton } from '@/src/components/HideNoticeButton'
import { NeedProgress } from '@/src/components/NeedProgress'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { useEventWhen } from '@/src/hooks/useMosqueEvents'
import type { MosqueNeed } from '@/src/services/api'

/**
 * What the mosque needs, under the Janaza notice on the Home card. Shows the newest need; a tap opens
 * the box with every need and its details. Renders nothing when the mosque has no open needs.
 */
export function MosqueNeedsBox({
  mosqueId,
  mosqueName,
  needs,
  onHide,
  inset = true,
}: {
  mosqueId: string
  mosqueName: string
  needs: MosqueNeed[]
  onHide: (id: string) => void
  inset?: boolean
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t, digits } = useLanguage()
  const when = useEventWhen()
  const [open, setOpen] = useState(false)
  const [giving, setGiving] = useState<MosqueNeed | null>(null)
  const gold = mode === 'dark' ? '#F2C36B' : '#7A4B00'

  if (!needs.length && !giving) return null

  const more = needs.length - 1
  const canOpen = more > 0 || Boolean(needs[0]?.details)
  const toggle = (event: GestureResponderEvent) => {
    event.stopPropagation?.()
    setOpen((value) => !value)
  }

  const actionButton = (need: MosqueNeed) => (
    <Pressable
      onPress={(event) => {
        event.stopPropagation?.()
        if (need.canDonate) setGiving(need)
        else openNeedLink(need.link)
      }}
      hitSlop={6}
      accessibilityRole={need.canDonate ? 'button' : 'link'}
      accessibilityLabel={`${need.kind === 'fundraising' ? t('needs.donate') : t('needs.openLink')}. ${need.title}`}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
      <Text style={styles.buttonText}>{need.kind === 'fundraising' ? t('needs.donate') : t('needs.openLink')}</Text>
    </Pressable>
  )

  return (
    <View style={[styles.wrap, inset && styles.inset]}>
      {(open ? needs : needs.slice(0, 1)).map((need, index) => {
        const kind = needKind(need.kind)
        return (
          <View key={need.id} style={styles.row}>
            <Pressable
              onPress={toggle}
              disabled={!canOpen}
              accessibilityRole={canOpen ? 'button' : 'text'}
              accessibilityState={canOpen ? { expanded: open } : undefined}
              style={styles.main}>
              <View style={styles.icon}>
                <Ionicons name={kind.icon} size={16} color={gold} />
              </View>
              <View style={styles.copy}>
                {index === 0 ? <Text style={styles.kicker}>{t('needs.title')}</Text> : null}
                <Text style={styles.name} numberOfLines={open ? undefined : 2}>
                  {need.title}
                </Text>
                <Text style={styles.kind}>
                  {t(kind.label)}
                  {!open && more > 0 ? ` · ${digits(t('needs.more', { count: more }))}` : ''}
                </Text>
                {need.endsAt ? <Text style={styles.kind}>{t('needs.untilAt', { when: when(new Date(need.endsAt)) })}</Text> : null}
                {open && need.details ? <Text style={styles.details}>{need.details}</Text> : null}
                <NeedProgress need={need} />
              </View>
            </Pressable>
            <View style={styles.actions}>
              {need.canDonate || need.link ? (
                actionButton(need)
              ) : !open && canOpen ? (
                <Pressable onPress={toggle} hitSlop={6} accessibilityRole="button" style={({ pressed }) => [styles.button, styles.buttonSoft, pressed && styles.pressed]}>
                  <Text style={[styles.buttonText, styles.buttonTextSoft]}>{t('needs.details')}</Text>
                </Pressable>
              ) : null}
              <HideNoticeButton color={gold} label={need.title} onPress={() => onHide(need.id)} />
            </View>
          </View>
        )
      })}
      {open && needs.some((need) => need.link && !need.canDonate) ? <Text style={styles.footnote}>{t('needs.footnote')}</Text> : null}
      {open ? (
        <Pressable onPress={toggle} hitSlop={6} accessibilityRole="button" style={styles.less}>
          <Text style={styles.lessText}>{t('needs.less')}</Text>
          <Ionicons name="chevron-up" size={14} color={gold} />
        </Pressable>
      ) : null}
      {giving ? (
        <DonateSheet mosqueId={mosqueId} mosqueName={mosqueName} needId={giving.id} needTitle={giving.title} onClose={() => setGiving(null)} />
      ) : null}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const ink = dark ? '#EEF1FA' : '#0F1F2E'
  const gold = dark ? '#F2C36B' : '#7A4B00'
  return {
    inset: { marginHorizontal: 12, marginTop: 10 },
    wrap: { gap: 12, padding: 12, borderRadius: 18, backgroundColor: dark ? '#2B2618' : '#FBF2DF' },
    // The buttons go under the text when both don't fit on one line.
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    actions: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 42 },
    main: { flexGrow: 1, flexShrink: 1, flexBasis: 220, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    icon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? '#3D3420' : '#FFFFFF' },
    copy: { flex: 1, minWidth: 0, gap: 1 },
    kicker: { fontFamily: 'Figtree_700Bold', fontSize: 10.5, letterSpacing: 0.7, textTransform: 'uppercase', color: gold },
    name: { fontFamily: 'Figtree_700Bold', fontSize: 14, lineHeight: 18, color: ink },
    kind: { fontFamily: 'Figtree_600SemiBold', fontSize: 12, lineHeight: 16, color: gold },
    details: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 17, color: dark ? '#D5D9E8' : '#4B5563', marginTop: 3 },
    button: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: ink },
    buttonSoft: { backgroundColor: dark ? '#3D3420' : '#FFFFFF' },
    buttonText: { fontFamily: 'Figtree_700Bold', fontSize: 12.5, color: dark ? '#0F1F2E' : '#FFFFFF' },
    buttonTextSoft: { color: gold },
    pressed: { opacity: 0.75 },
    footnote: { fontFamily: 'Figtree_500Medium', fontSize: 11, lineHeight: 15, color: dark ? '#BDC7E3' : '#5A6676' },
    less: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: 4 },
    lessText: { fontFamily: 'Figtree_600SemiBold', fontSize: 12.5, color: gold },
  }
})
