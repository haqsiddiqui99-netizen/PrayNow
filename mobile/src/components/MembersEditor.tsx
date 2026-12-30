import { Ionicons } from '@expo/vector-icons'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { blankEditorMember, MEMBER_ROLES, memberRoleName, toggleMemberRole, type EditorMember, type Gender } from '@/src/utils/members'

const GENDERS: Gender[] = ['male', 'female']

/**
 * One list for the imam, mo'azzin and committee members. The position in the list (1, 2, 3…) is the order
 * the app shows them in, so the arrows decide who appears first.
 */
export function MembersEditor({
  members,
  onChange,
}: {
  members: EditorMember[]
  onChange: (next: EditorMember[]) => void
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t } = useLanguage()
  const paper = paperColors(mode)

  const update = (index: number, patch: Partial<EditorMember>) =>
    onChange(members.map((m, i) => (i === index ? { ...m, ...patch } : m)))

  const move = (index: number, by: -1 | 1) => {
    const target = index + by
    if (target < 0 || target >= members.length) return
    const next = [...members]
    ;[next[index], next[target]] = [next[target], next[index]]
    onChange(next)
  }

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{t('members.title')}</Text>
      <Text style={styles.hint}>{t('members.orderHint')} {t('members.rolesHint')}</Text>
      <View style={styles.card}>
        {members.map((member, index) => (
          <View key={index} style={[styles.row, index > 0 && styles.rowBorder]}>
            <View style={styles.rank}>
              <Pressable
                onPress={() => move(index, -1)}
                disabled={index === 0}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel={t('members.moveUp')}
                style={[styles.arrow, index === 0 && styles.arrowOff]}>
                <Ionicons name="chevron-up" size={16} color={paper.ink} />
              </Pressable>
              <Text style={styles.rankNum}>{index + 1}</Text>
              <Pressable
                onPress={() => move(index, 1)}
                disabled={index === members.length - 1}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel={t('members.moveDown')}
                style={[styles.arrow, index === members.length - 1 && styles.arrowOff]}>
                <Ionicons name="chevron-down" size={16} color={paper.ink} />
              </Pressable>
            </View>

            <View style={styles.inputs}>
              <Text style={styles.picked}>{member.roles.map((role) => memberRoleName(role, t)).join(' · ')}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                {MEMBER_ROLES.map((key) => {
                  const on = member.roles.includes(key)
                  return (
                    <Pressable
                      key={key}
                      onPress={() => update(index, { roles: toggleMemberRole(member.roles, key) })}
                      style={[styles.chip, on && styles.chipOn]}
                      accessibilityRole="checkbox"
                      aria-checked={on}>
                      {on ? <Ionicons name="checkmark" size={13} color={paper.onInk} /> : null}
                      <Text style={[styles.chipText, on && styles.chipTextOn]}>{memberRoleName(key, t)}</Text>
                    </Pressable>
                  )
                })}
              </ScrollView>
              <TextInput
                style={styles.input}
                value={member.name}
                placeholder={t('staff.name')}
                placeholderTextColor={paper.faint}
                onChangeText={(v) => update(index, { name: v })}
              />
              <TextInput
                style={styles.input}
                value={member.mobile}
                placeholder={t('staff.mobile')}
                placeholderTextColor={paper.faint}
                keyboardType="phone-pad"
                onChangeText={(v) => update(index, { mobile: v })}
              />
              <View style={styles.metaRow}>
                <TextInput
                  style={[styles.input, styles.ageInput]}
                  value={member.age}
                  placeholder={t('members.age')}
                  placeholderTextColor={paper.faint}
                  keyboardType="number-pad"
                  maxLength={3}
                  onChangeText={(v) => update(index, { age: v.replace(/\D/g, '') })}
                />
                {GENDERS.map((g) => {
                  const on = member.gender === g
                  return (
                    <Pressable
                      key={g}
                      onPress={() => update(index, { gender: on ? '' : g })}
                      style={[styles.chip, styles.genderChip, on && styles.chipOn]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}>
                      <Text style={[styles.chipText, on && styles.chipTextOn]}>
                        {g === 'male' ? t('members.male') : t('members.female')}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>
            </View>

            <Pressable
              onPress={() => onChange(members.filter((_, i) => i !== index))}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t('staff.remove')}
              style={styles.remove}>
              <Ionicons name="close" size={16} color={paper.muted} />
            </Pressable>
          </View>
        ))}
        <Pressable
          style={[styles.add, members.length > 0 && styles.addBorder]}
          onPress={() =>
            onChange([...members, blankEditorMember(members.length === 0 ? 'imam' : members.length === 1 ? 'moazzin' : 'member')])
          }>
          <Ionicons name="add" size={16} color={paper.ink} />
          <Text style={styles.addText}>{t('members.add')}</Text>
        </Pressable>
      </View>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    wrap: { marginBottom: 10 },
    title: { fontFamily: 'Figtree_700Bold', fontSize: 12.5, color: paper.ink, marginBottom: 2, marginHorizontal: 4 },
    hint: { fontFamily: 'Figtree_500Medium', fontSize: 12, color: paper.muted, marginBottom: 6, marginHorizontal: 4 },
    card: { backgroundColor: paper.card, borderRadius: 16, borderWidth: 1, borderColor: paper.line, paddingHorizontal: 12 },
    row: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingVertical: 10 },
    rowBorder: { borderTopWidth: 1, borderTopColor: paper.line },
    rank: { alignItems: 'center', gap: 2, width: 26, paddingTop: 2 },
    rankNum: { fontFamily: 'Figtree_800ExtraBold', fontSize: 15, color: paper.ink },
    arrow: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    arrowOff: { opacity: 0.35 },
    inputs: { flex: 1, gap: 8, minWidth: 0 },
    picked: { fontFamily: 'Figtree_700Bold', fontSize: 13, lineHeight: 18, color: paper.ink, marginTop: 4 },
    chips: { gap: 6, paddingVertical: 2 },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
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
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    ageInput: { width: 76, textAlign: 'center' },
    genderChip: { paddingVertical: 9 },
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
    add: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 12 },
    addBorder: { borderTopWidth: 1, borderTopColor: paper.line },
    addText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.ink },
  }
})
