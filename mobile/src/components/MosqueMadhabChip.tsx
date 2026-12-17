import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { FilterBox, FilterRow, FilterSheet } from '@/src/components/FilterSheet'
import { paperColors, radius } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { MOSQUE_MADHAB_OPTIONS, toggleMadhab, type MosqueMadhabId } from '@/src/utils/mosqueSort'

type Option = (typeof MOSQUE_MADHAB_OPTIONS)[number] & { id: MosqueMadhabId }

const OPTIONS = MOSQUE_MADHAB_OPTIONS.filter((o): o is Option => o.id !== 'all')

/** One box each in the sheet. Barelvi and Deobandi are buttons inside the Hanafi box. */
const GROUPS: MosqueMadhabId[][] = [['hanafi'], ['ahle-hadees'], ['shafii', 'maliki', 'hanbali'], ['jafri']]

/** School or group filter button on Home. */
export function MosqueMadhabChip({
  value,
  onChange,
}: {
  /** Selected schools or groups. Empty means all mosques (no filter). */
  value: readonly MosqueMadhabId[]
  onChange: (madhabs: MosqueMadhabId[]) => void
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t, digits } = useLanguage()
  const [open, setOpen] = useState(false)

  const active = value.length > 0
  const first = OPTIONS.find((o) => o.id === value[0])
  const firstName = first ? t(first.name) : t('filter.madhab')
  const label = value.length <= 1 ? firstName : `${firstName} +${digits(value.length - 1)}`

  const toggle = (id: MosqueMadhabId) => onChange(toggleMadhab(value, id))

  const renderRow = (id: MosqueMadhabId, index: number) => {
    const option = OPTIONS.find((o) => o.id === id)
    if (!option) return null
    const children = OPTIONS.filter((o) => o.parent === id)
    return (
      <FilterRow
        key={id}
        label={t(option.longName ?? option.name)}
        note={option.imam ? t(option.imam) : undefined}
        on={value.includes(id)}
        first={index === 0}
        onPress={() => toggle(id)}>
        {children.length ? (
          <View style={styles.pills}>
            {children.map((child) => {
              const childOn = value.includes(child.id)
              return (
                <Pressable
                  key={child.id}
                  onPress={() => toggle(child.id)}
                  accessibilityRole="checkbox"
                  accessibilityLabel={t(child.longName ?? child.name)}
                  aria-checked={childOn}
                  style={({ pressed }) => [styles.pill, childOn && styles.pillOn, pressed && styles.pressed]}>
                  <Text style={[styles.pillText, childOn && styles.pillTextOn]} numberOfLines={1}>
                    {t(child.name)}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        ) : null}
      </FilterRow>
    )
  }

  return (
    <>
      <Pressable
        style={[styles.chip, active && styles.chipActive]}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        aria-expanded={open}
        accessibilityLabel={active ? `${t('filter.madhab')}: ${label}` : t('filter.madhab')}>
        <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>
          {label}
        </Text>
        <Ionicons name="chevron-down" size={14} color={active ? paper.onInk : paper.muted} />
      </Pressable>

      <FilterSheet
        visible={open}
        title={t('correction.topicMaslak')}
        onClose={() => setOpen(false)}
        all={!active}
        onClear={() => onChange([])}>
        {GROUPS.map((ids) => (
          <FilterBox key={ids[0]}>{ids.map(renderRow)}</FilterBox>
        ))}
      </FilterSheet>
    </>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: radius.pill,
      backgroundColor: paper.chip,
      flexShrink: 0,
    },
    chipActive: { backgroundColor: paper.ink },
    chipText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.ink, maxWidth: 110 },
    chipTextActive: { color: paper.onInk },
    pills: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingBottom: 10 },
    pill: {
      flex: 1,
      minHeight: 34,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 10,
      borderRadius: radius.pill,
      backgroundColor: paper.chip,
    },
    pillOn: { backgroundColor: paper.ink },
    pillText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.ink },
    pillTextOn: { color: paper.onInk },
    pressed: { opacity: 0.7 },
  }
})
