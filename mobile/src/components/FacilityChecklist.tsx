import { Ionicons } from '@expo/vector-icons'
import { memo, useMemo, useState } from 'react'
import { Text, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { facilityTranslationKey } from '@/src/i18n/translations'
import type { TranslationKey } from '@/src/i18n/translations'
import { cardFacilities, renderFacilityIcon } from '@/src/utils/facilities'

/** "Chairs available" next to a red cross would contradict itself, so these two use a plain name here. */
const PLAIN_NAMES: Partial<Record<TranslationKey, TranslationKey>> = {
  'facility.chairs': 'facility.chairsPlain',
  'facility.drinkingWater': 'facility.waterPlain',
}

const columnsFor = (width: number) => (width >= 900 ? 4 : width >= 600 ? 3 : 2)

/** Every facility of a mosque in even columns, with a green tick or a red cross. */
export const FacilityChecklist = memo(function FacilityChecklist({
  facilities,
  capacity,
  bare = false,
}: {
  facilities: string[] | undefined
  /** Already written for the reader, e.g. "150 capacity". Empty when unknown. */
  capacity: string
  /** Inside a drop-down row that already says "Facilities": no heading and no outer padding. */
  bare?: boolean
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t, facilityName } = useLanguage()
  const [columns, setColumns] = useState(2)
  const list = useMemo(() => cardFacilities(facilities), [facilities])
  const dark = mode === 'dark'
  const paper = paperColors(mode)

  const label = (name: string) => {
    const key = facilityTranslationKey(name)
    const plain = key ? PLAIN_NAMES[key] : undefined
    return plain ? t(plain) : facilityName(name)
  }

  // Nothing to list: one plain line, no heading.
  if (!list.length && !capacity) {
    return (
      <View style={styles.wrap}>
        <Text style={[styles.empty, { marginTop: 0 }]}>{t('mosque.facilitiesEmpty')}</Text>
      </View>
    )
  }

  return (
    <View style={bare ? styles.bare : styles.wrap} onLayout={(event) => setColumns(columnsFor(event.nativeEvent.layout.width))}>
      <View style={[styles.head, bare && !capacity && styles.hidden]}>
        {bare ? <View /> : <Text style={styles.title}>{t('filter.facilities')}</Text>}
        {capacity ? (
          <View style={styles.capacity}>
            <Text style={styles.capacityText}>{capacity}</Text>
          </View>
        ) : null}
      </View>
      {list.length ? (
        <View style={styles.grid}>
          {list.map(({ name, available }) => {
            const text = label(name)
            return (
              <View key={name} style={[styles.cell, { width: `${100 / columns}%` }]}>
                <View accessible accessibilityLabel={available ? text : t('facility.notAvailable', { name: text })} style={styles.item}>
                  <View style={styles.icon}>{renderFacilityIcon(name, 16, available ? (dark ? '#A9B4F5' : '#1B5E52') : paper.muted)}</View>
                  <Text style={[styles.name, !available && styles.nameOff]} numberOfLines={2}>
                    {text}
                  </Text>
                  <Ionicons
                    name={available ? 'checkmark-circle-outline' : 'close-circle-outline'}
                    size={19}
                    color={available ? (dark ? '#5FCBAE' : '#1F7A68') : dark ? '#FF7A6B' : '#D2331F'}
                  />
                </View>
              </View>
            )
          })}
        </View>
      ) : capacity ? null : (
        <Text style={styles.empty}>{t('mosque.facilitiesEmpty')}</Text>
      )}
    </View>
  )
})

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    wrap: { paddingHorizontal: 12, paddingTop: 12, paddingBottom: 12 },
    bare: { marginHorizontal: -6 },
    hidden: { display: 'none' },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 6, marginBottom: 2 },
    title: { fontFamily: 'Figtree_700Bold', fontSize: 14, lineHeight: 19, color: paper.ink },
    capacity: { flexShrink: 0 },
    capacityText: { fontFamily: 'Figtree_600SemiBold', fontSize: 12.5, lineHeight: 17, color: paper.muted },
    grid: { flexDirection: 'row', flexWrap: 'wrap' },
    cell: { paddingHorizontal: 6 },
    item: { flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 40, paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: paper.line },
    icon: { width: 20, alignItems: 'center' },
    name: { flex: 1, minWidth: 0, fontFamily: 'Figtree_600SemiBold', fontSize: 12.5, lineHeight: 16, color: paper.ink },
    nameOff: { color: paper.muted },
    empty: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 17, color: paper.muted, paddingHorizontal: 6, marginTop: 4 },
  }
})
