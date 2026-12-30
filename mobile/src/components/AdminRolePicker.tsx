import { Ionicons } from '@expo/vector-icons'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { useTheme } from '@/src/context/ThemeContext'
import { makeAdminStyles } from '@/src/utils/adminTheme'
import { ADMIN_ROLES, adminRoleLabel, splitRoles, toggleRole } from '@/src/utils/adminRoles'

/** All roles as chips. One person can have several; `onPick` gets them all, separated by commas. */
export function AdminRoleChips({ value = '', onPick }: { value?: string; onPick: (roles: string) => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t } = useLanguage()
  const picked = splitRoles(value)
  return (
    <>
      <Text style={styles.hint}>{t('owner.adm.roleMany')}</Text>
      <View style={styles.chips}>
        {ADMIN_ROLES.map((role) => {
          const on = picked.includes(role)
          return (
            <Pressable
              key={role}
              style={({ pressed }) => [styles.chip, on && styles.chipOn, pressed && styles.pressed]}
              onPress={() => onPick(toggleRole(value, role))}
              accessibilityRole="checkbox"
              aria-checked={on}>
              {on ? <Ionicons name="checkmark" size={14} color={paperColors(mode).onInk} /> : null}
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{adminRoleLabel(role, t)}</Text>
            </Pressable>
          )
        })}
      </View>
    </>
  )
}

/** A field that shows the chosen roles and opens the chips when tapped. */
export function AdminRoleField({ value, onPick, bad }: { value?: string; onPick: (roles: string) => void; bad?: boolean }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const label = adminRoleLabel(value, t)
  return (
    <View>
      <Pressable
        style={({ pressed }) => [styles.field, bad && styles.fieldBad, pressed && styles.pressed]}
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={`${t('owner.adm.role')}: ${label || t('owner.adm.rolePh')}`}
        aria-expanded={open}>
        <Text style={[styles.fieldText, !label && styles.placeholder]} numberOfLines={2}>
          {label || t('owner.adm.rolePh')}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={paper.faint} />
      </Pressable>
      {open ? (
        <>
          <AdminRoleChips value={value} onPick={onPick} />
          {label ? (
            <Pressable style={({ pressed }) => [styles.done, pressed && styles.pressed]} onPress={() => setOpen(false)} accessibilityRole="button">
              <Text style={[styles.chipText, styles.chipTextOn]}>{t('owner.adm.done')}</Text>
            </Pressable>
          ) : null}
        </>
      ) : null}
    </View>
  )
}

const useStyles = makeAdminStyles(({ mode }) => {
  const paper = paperColors(mode)
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    field: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingVertical: 8, borderWidth: 1, borderColor: paper.line, backgroundColor: paper.page, borderRadius: 14, paddingHorizontal: 14 },
    fieldBad: { borderColor: mode === 'dark' ? '#FF9A8F' : '#B3261E' },
    fieldText: { fontFamily: 'Figtree_500Medium', flex: 1, minWidth: 0, fontSize: 15, color: paper.ink },
    placeholder: { color: paper.faint },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
    hint: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, color: paper.muted, marginTop: 10 },
    done: { alignSelf: 'flex-start', marginTop: 12, paddingHorizontal: 20, paddingVertical: 9, borderRadius: 999, backgroundColor: paper.ink },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: paper.line, backgroundColor: paper.card, borderRadius: 999, paddingHorizontal: 13, paddingVertical: 8 },
    chipOn: { backgroundColor: paper.ink, borderColor: paper.ink },
    chipText: { ...bold, fontSize: 13, color: paper.ink },
    chipTextOn: { color: paper.onInk },
    pressed: { opacity: 0.7 },
  }
})
