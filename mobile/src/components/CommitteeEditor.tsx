import { Ionicons } from '@expo/vector-icons'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import type { TranslationKey } from '@/src/i18n/translations'
import type { PersonContact } from '@/src/types'
import { COMMITTEE_ROLES, isCommitteeRole } from '@/src/utils/committee'

/** Editable committee list: a role, a name and an optional mobile for each member. */
export function CommitteeEditor({
  people,
  onChange,
}: {
  people: PersonContact[]
  onChange: (next: PersonContact[]) => void
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t } = useLanguage()
  const paper = paperColors(mode)

  const blank = (role: string): PersonContact => ({ name: '', mobile: '', photo: '', role })
  const update = (index: number, patch: Partial<PersonContact>) =>
    onChange(people.map((p, i) => (i === index ? { ...p, ...patch } : p)))

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{t('committee.title')}</Text>
      <View style={styles.card}>
        {people.map((person, index) => {
          const role = isCommitteeRole(person.role) ? person.role : 'member'
          return (
            <View key={index} style={[styles.row, index > 0 && styles.rowBorder]}>
              <View style={styles.inputs}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                  {COMMITTEE_ROLES.map((key) => {
                    const on = role === key
                    return (
                      <Pressable
                        key={key}
                        onPress={() => update(index, { role: key })}
                        style={[styles.chip, on && styles.chipOn]}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}>
                        <Text style={[styles.chipText, on && styles.chipTextOn]}>
                          {t(`committee.role.${key}` as TranslationKey)}
                        </Text>
                      </Pressable>
                    )
                  })}
                </ScrollView>
                <TextInput
                  style={styles.input}
                  value={person.name}
                  placeholder={t('staff.name')}
                  placeholderTextColor={paper.faint}
                  onChangeText={(v) => update(index, { name: v })}
                />
                <TextInput
                  style={styles.input}
                  value={person.mobile}
                  placeholder={t('staff.mobile')}
                  placeholderTextColor={paper.faint}
                  keyboardType="phone-pad"
                  onChangeText={(v) => update(index, { mobile: v })}
                />
              </View>
              <Pressable
                onPress={() => onChange(people.filter((_, i) => i !== index))}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t('staff.remove')}
                style={styles.remove}>
                <Ionicons name="close" size={16} color={paper.muted} />
              </Pressable>
            </View>
          )
        })}
        <Pressable
          style={[styles.add, people.length > 0 && styles.addBorder]}
          onPress={() => onChange([...people, blank(people.length === 0 ? 'chairman' : 'member')])}>
          <Ionicons name="add" size={16} color={paper.ink} />
          <Text style={styles.addText}>{t('committee.add')}</Text>
        </Pressable>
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
    row: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingVertical: 10 },
    rowBorder: { borderTopWidth: 1, borderTopColor: paper.line },
    inputs: { flex: 1, gap: 8, minWidth: 0 },
    chips: { gap: 6, paddingVertical: 2 },
    chip: {
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: paper.line,
      backgroundColor: paper.chip,
    },
    chipOn: { backgroundColor: paper.ink, borderColor: paper.ink },
    chipText: { fontFamily: 'Figtree_600SemiBold', fontSize: 12.5, color: paper.muted },
    chipTextOn: { color: paper.onInk },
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
    remove: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip, marginTop: 2 },
    add: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      paddingVertical: 12,
    },
    addBorder: { borderTopWidth: 1, borderTopColor: paper.line },
    addText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.ink },
  }
})
