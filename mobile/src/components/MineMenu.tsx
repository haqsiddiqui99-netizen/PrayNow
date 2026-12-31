import { Ionicons } from '@expo/vector-icons'
import type { ComponentProps } from 'react'
import { I18nManager, Pressable, Text, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import type { TranslationKey } from '@/src/i18n/translations'
import type { MinePage } from '@/src/services/managerWaiting'

export type MineRow = { id: MinePage; label: TranslationKey; icon: ComponentProps<typeof Ionicons>['name']; count: number }

/** The short menu on My mosque. A number says how many things wait on that page. */
export function MineMenu({ rows, onOpen }: { rows: MineRow[]; onOpen: (page: MinePage) => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t, digits } = useLanguage()
  return (
    <>
      {rows.map(({ id, label, icon, count }, i) => (
        <Pressable
          key={id}
          onPress={() => onOpen(id)}
          accessibilityRole="button"
          accessibilityLabel={count ? `${t(label)}, ${t('itikaf.waitingCount', { count })}` : t(label)}
          style={[styles.row, i > 0 && styles.line]}>
          <Ionicons name={icon} size={20} color={paper.ink} />
          <Text style={styles.label}>{t(label)}</Text>
          {count ? (
            <View style={styles.badge}>
              <Text style={styles.count}>{digits(count)}</Text>
            </View>
          ) : null}
          <Ionicons name={I18nManager.isRTL ? 'chevron-back' : 'chevron-forward'} size={17} color={paper.muted} />
        </Pressable>
      ))}
    </>
  )
}

/** The top of a page opened from the menu. */
export function MinePageHeader({ label, mosqueName, onBack }: { label: TranslationKey; mosqueName: string; onBack: () => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t } = useLanguage()
  return (
    <View style={styles.header}>
      <Pressable onPress={onBack} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('common.back')} style={styles.back}>
        <Ionicons name={I18nManager.isRTL ? 'chevron-forward' : 'chevron-back'} size={20} color={paperColors(mode).ink} />
      </Pressable>
      <View style={styles.titles}>
        <Text style={styles.title} accessibilityRole="header">
          {t(label)}
        </Text>
        <Text style={styles.sub} numberOfLines={1}>
          {mosqueName}
        </Text>
      </View>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const paper = paperColors(mode)
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingVertical: 8 },
    line: { borderTopWidth: 1, borderTopColor: paper.line },
    label: { fontFamily: 'Figtree_600SemiBold', flex: 1, minWidth: 0, fontSize: 15.5, lineHeight: 21, color: paper.ink },
    badge: { minWidth: 26, height: 24, paddingHorizontal: 8, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? '#3A2E12' : '#FBF0D9' },
    count: { ...bold, fontSize: 13, color: dark ? '#F2C36B' : '#75500F' },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingBottom: 6 },
    back: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    titles: { flex: 1, minWidth: 0 },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 23, lineHeight: 28, letterSpacing: -0.3, color: paper.ink },
    sub: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 17, color: paper.muted },
  }
})
