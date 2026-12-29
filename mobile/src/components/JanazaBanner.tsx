import { Ionicons } from '@expo/vector-icons'
import { Pressable, Text, View } from 'react-native'
import { HideNoticeButton } from '@/src/components/HideNoticeButton'
import { useInbox } from '@/src/context/InboxContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { useJanaza } from '@/src/hooks/useJanaza'
import { useEventWhen } from '@/src/hooks/useMosqueEvents'
import type { Mosque } from '@/src/types'
import { janazaTimeLine } from '@/src/utils/share'

const F = {
  medium: 'Figtree_500Medium',
  semi: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
} as const

/** Upcoming janaza prayers at one mosque. Renders nothing when there are none. */
export function JanazaBanner({
  mosque,
  inset = true,
  hidden,
  onHide,
}: {
  mosque: Mosque
  inset?: boolean
  /** Ids left out because this person hid them. */
  hidden?: ReadonlySet<string>
  /** Adds a Hide button to each one. */
  onHide?: (id: string) => void
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const lang = useLanguage()
  const { t } = lang
  const when = useEventWhen()
  const { openJanaza } = useInbox()
  const all = useJanaza(mosque.id)
  const list = hidden ? all.filter((janaza) => !hidden.has(janaza.id)) : all
  const ink = mode === 'dark' ? '#EEF1FA' : '#0F1F2E'

  if (!list.length) return null

  return (
    <View style={[styles.wrap, inset && styles.inset]}>
      {list.map((janaza) => {
        const at = when(new Date(janaza.prayerAt))
        const timeLine = janazaTimeLine(lang, janaza, at)
        return (
          <View key={janaza.id} style={styles.row}>
            <Pressable
              onPress={(event) => {
                event.stopPropagation?.()
                openJanaza(janaza)
              }}
              accessibilityRole="button"
              style={({ pressed }) => [styles.open, pressed && styles.pressed]}>
              <View style={styles.icon}>
                <Ionicons name="flower-outline" size={16} color={ink} />
              </View>
              <View style={styles.copy}>
                <Text style={styles.kicker}>{t('janaza.title')}</Text>
                {janaza.deceasedName ? (
                  <Text style={styles.name} numberOfLines={1}>
                    {janaza.deceasedName}
                  </Text>
                ) : null}
                {janaza.community ? (
                  <Text style={styles.detail} numberOfLines={1}>
                    {janaza.community}
                  </Text>
                ) : null}
                <Text style={styles.when} numberOfLines={1}>
                  {timeLine}
                </Text>
                {janaza.prayerPlace ? (
                  <Text style={[styles.detail, styles.place]} numberOfLines={2}>
                    {t('janaza.placeAt', { place: janaza.prayerPlace })}
                  </Text>
                ) : null}
                {janaza.burial ? (
                  <Text style={styles.detail} numberOfLines={1}>
                    {t('janaza.burialAt', { place: janaza.burial })}
                  </Text>
                ) : null}
                {janaza.note ? (
                  <Text style={styles.detail} numberOfLines={2}>
                    {janaza.note}
                  </Text>
                ) : null}
              </View>
            </Pressable>
            <View style={styles.actions}>
              <Pressable
                onPress={(event) => {
                  event.stopPropagation?.()
                  openJanaza(janaza)
                }}
                hitSlop={8}
                accessibilityRole="button"
                style={({ pressed }) => [styles.share, pressed && styles.pressed]}>
                <Text style={styles.shareText}>{t('needs.details')}</Text>
                <Ionicons name="chevron-forward" size={14} color={ink} />
              </Pressable>
              {onHide ? <HideNoticeButton color={ink} label={janaza.deceasedName || t('janaza.title')} onPress={() => onHide(janaza.id)} /> : null}
            </View>
          </View>
        )
      })}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const ink = dark ? '#EEF1FA' : '#0F1F2E'
  const muted = dark ? '#BDC7E3' : '#5A6676'
  const chip = dark ? '#1E2745' : '#EEF1F6'
  return {
    wrap: { gap: 8, padding: 12, borderRadius: 18, backgroundColor: dark ? '#18213D' : '#F3F5F8' },
    inset: { marginHorizontal: 12, marginTop: 10 },
    // The Details button goes under the details when both don't fit on one line.
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 8 },
    open: { flexGrow: 1, flexShrink: 1, flexBasis: 220, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    icon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: chip },
    copy: { flex: 1, minWidth: 0, gap: 1 },
    kicker: { fontFamily: F.bold, fontSize: 10.5, letterSpacing: 0.7, textTransform: 'uppercase', color: muted },
    name: { fontFamily: F.bold, fontSize: 14.5, color: ink },
    when: { fontFamily: F.semi, fontSize: 13, color: ink },
    place: { fontFamily: F.semi, color: ink },
    detail: { fontFamily: F.medium, fontSize: 12, lineHeight: 16, color: muted },
    actions: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 42 },
    share: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: chip },
    shareText: { fontFamily: F.bold, fontSize: 12.5, color: ink },
    pressed: { opacity: 0.7 },
  }
})
