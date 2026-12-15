import { Ionicons } from '@expo/vector-icons'
import { Pressable, Text, TextInput, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import type { PersonContact } from '@/src/types'

/** Editable list of imams or mo'azzins: a name and an optional mobile each. */
export function StaffListEditor({
  title,
  people,
  onChange,
  addLabel,
}: {
  title: string
  people: PersonContact[]
  onChange: (next: PersonContact[]) => void
  addLabel: string
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t } = useLanguage()
  const paper = paperColors(mode)

  const update = (index: number, patch: Partial<PersonContact>) =>
    onChange(people.map((p, i) => (i === index ? { ...p, ...patch } : p)))

  // Always show at least one empty row so the fields are visible.
  const rows = people.length ? people : [{ name: '', mobile: '', photo: '' }]

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{title}</Text>
      <View style={styles.card}>
        {rows.map((person, index) => (
          <View key={index} style={[styles.row, index > 0 && styles.rowBorder]}>
            <View style={styles.inputs}>
              <TextInput
                style={styles.input}
                value={person.name}
                placeholder={t('staff.name')}
                placeholderTextColor={paper.faint}
                onChangeText={(v) => (people.length ? update(index, { name: v }) : onChange([{ name: v, mobile: '', photo: '' }]))}
              />
              <TextInput
                style={styles.input}
                value={person.mobile}
                placeholder={t('staff.mobile')}
                placeholderTextColor={paper.faint}
                keyboardType="phone-pad"
                onChangeText={(v) => (people.length ? update(index, { mobile: v }) : onChange([{ name: '', mobile: v, photo: '' }]))}
              />
            </View>
            {people.length > 0 ? (
              <Pressable
                onPress={() => onChange(people.filter((_, i) => i !== index))}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t('staff.remove')}
                style={styles.remove}>
                <Ionicons name="close" size={16} color={paper.muted} />
              </Pressable>
            ) : null}
          </View>
        ))}
        {people.length > 0 ? (
          <Pressable style={styles.add} onPress={() => onChange([...people, { name: '', mobile: '', photo: '' }])}>
            <Ionicons name="add" size={16} color={paper.ink} />
            <Text style={styles.addText}>{addLabel}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    wrap: { marginBottom: 10 },
    title: { fontFamily: 'Figtree_700Bold', fontSize: 12.5, color: paper.ink, marginBottom: 5, marginHorizontal: 4 },
    card: { backgroundColor: paper.card, borderRadius: 16, borderWidth: 1, borderColor: paper.line, paddingHorizontal: 12 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
    rowBorder: { borderTopWidth: 1, borderTopColor: paper.line },
    inputs: { flex: 1, gap: 8 },
    input: {
      borderWidth: 1,
      borderColor: paper.line,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      backgroundColor: paper.chip,
      color: paper.ink,
      fontFamily: 'Figtree_500Medium',
      fontSize: 14,
    },
    remove: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    add: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      paddingVertical: 12,
      borderTopWidth: 1,
      borderTopColor: paper.line,
    },
    addText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.ink },
  }
})
