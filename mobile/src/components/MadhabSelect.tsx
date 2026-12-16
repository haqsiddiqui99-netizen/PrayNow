import { Ionicons } from '@expo/vector-icons'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { MOSQUE_MADHAB_OPTIONS, madhabIdOf } from '@/src/utils/mosqueSort'

const OPTIONS = MOSQUE_MADHAB_OPTIONS.filter((option) => option.id !== 'all')

/**
 * Dropdown of the same madhabs as the Home filter. An older value that is not in
 * the list (such as "Sunni") stays shown and saved until another one is picked.
 */
export function MadhabSelect({ value, onChange }: { value: string; onChange: (label: string) => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const selectedId = madhabIdOf(value)
  const shown = OPTIONS.find((option) => option.id === selectedId)?.label ?? value.trim()

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{t('owner.madhab')}</Text>
      <Pressable
        style={({ pressed }) => [styles.field, pressed && styles.pressed]}
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={`${t('owner.madhab')}: ${shown || t('owner.madhabPick')}`}
        aria-expanded={open}>
        <Text style={[styles.value, !shown && styles.placeholder]} numberOfLines={1}>
          {shown || t('owner.madhabPick')}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={paper.muted} />
      </Pressable>
      {open ? (
        <View style={styles.menu}>
          {OPTIONS.map((option, i) => {
            const on = option.id === selectedId
            return (
              <Pressable
                key={option.id}
                style={({ pressed }) => [styles.option, i > 0 && styles.optionBorder, pressed && styles.pressed]}
                onPress={() => {
                  onChange(option.label)
                  setOpen(false)
                }}
                accessibilityRole="button"
                aria-pressed={on}>
                <View style={styles.copy}>
                  <Text style={[styles.optionText, on && styles.optionOn]}>{option.label}</Text>
                  {option.imam ? <Text style={styles.imam}>{option.imam}</Text> : null}
                </View>
                {on ? <Ionicons name="checkmark" size={18} color={paper.ink} /> : null}
              </Pressable>
            )
          })}
        </View>
      ) : null}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    wrap: { marginBottom: 10 },
    label: { fontFamily: 'Figtree_600SemiBold', fontSize: 12.5, color: paper.ink, marginBottom: 5, marginHorizontal: 4 },
    field: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: paper.line, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: paper.card },
    value: { flex: 1, minWidth: 0, fontFamily: 'Figtree_500Medium', fontSize: 14, color: paper.ink },
    placeholder: { color: paper.faint },
    menu: { marginTop: 6, borderWidth: 1, borderColor: paper.line, borderRadius: 16, backgroundColor: paper.card, overflow: 'hidden' },
    option: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10 },
    optionBorder: { borderTopWidth: 1, borderTopColor: paper.line },
    copy: { flex: 1, minWidth: 0 },
    optionText: { fontFamily: 'Figtree_500Medium', fontSize: 14, color: paper.ink },
    optionOn: { fontFamily: 'Figtree_700Bold' },
    imam: { fontFamily: 'Figtree_500Medium', fontSize: 12, color: paper.muted, marginTop: 1 },
    pressed: { opacity: 0.7 },
  }
})
