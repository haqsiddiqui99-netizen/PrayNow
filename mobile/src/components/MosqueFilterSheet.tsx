import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { FilterBox, FilterRow, FilterSheet } from '@/src/components/FilterSheet'
import { paperColors, radius } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { FACILITY_FILTERS, renderFacilityIcon, type FacilityFilterId } from '@/src/utils/facilities'

/** Filter button on Home. Opens the facilities list in the same sheet as the school filter. */
export function MosqueFilterChip({
  facilities = [],
  onChangeFacilities,
  onClearAll,
  activeCount = 0,
}: {
  facilities?: FacilityFilterId[]
  onChangeFacilities: (ids: FacilityFilterId[]) => void
  onClearAll: () => void
  /** Badge on the button (facilities / radius, etc.). */
  activeCount?: number
}) {
  const styles = useStyles()
  const paper = paperColors(useTheme().mode)
  const { t, digits } = useLanguage()
  const [open, setOpen] = useState(false)

  const toggle = (id: FacilityFilterId) => {
    onChangeFacilities(facilities.includes(id) ? facilities.filter((x) => x !== id) : [...facilities, id])
  }

  return (
    <>
      <Pressable
        style={styles.filterBtn}
        onPress={() => setOpen(true)}
        hitSlop={6}
        accessibilityRole="button"
        aria-expanded={open}
        accessibilityLabel={t('common.filter')}>
        <Ionicons name="options-outline" size={16} color={paper.ink} />
        <Text style={styles.filterBtnText}>{t('common.filter')}</Text>
        {activeCount > 0 ? (
          <View style={styles.filterBadge}>
            <Text style={styles.filterBadgeText}>{digits(activeCount)}</Text>
          </View>
        ) : null}
      </Pressable>

      <FilterSheet
        visible={open}
        title={t('filter.facilities')}
        onClose={() => setOpen(false)}
        all={!facilities.length}
        onClear={onClearAll}>
        <FilterBox>
          {FACILITY_FILTERS.map((f, index) => (
            <FilterRow
              key={f.id}
              label={t(f.label)}
              icon={renderFacilityIcon(f.icon, 17, paper.muted)}
              on={facilities.includes(f.id)}
              first={index === 0}
              onPress={() => toggle(f.id)}
            />
          ))}
        </FilterBox>
      </FilterSheet>
    </>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    filterBtn: {
      flexGrow: 0,
      flexShrink: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: radius.pill,
      backgroundColor: paper.chip,
    },
    filterBtnText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.ink },
    filterBadge: {
      minWidth: 14,
      height: 14,
      borderRadius: 7,
      backgroundColor: '#B3261E',
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 3,
    },
    filterBadgeText: { fontFamily: 'Figtree_700Bold', fontSize: 8, color: '#fff' },
  }
})
