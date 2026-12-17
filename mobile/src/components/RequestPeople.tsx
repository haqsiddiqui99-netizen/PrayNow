import { Ionicons } from '@expo/vector-icons'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { adminRoleLabel } from '@/src/utils/adminRoles'
import { MEMBER_ROLES } from '@/src/utils/members'

export type RequestPerson = { id: string; role: string; name: string; mobile: string }

/** Who the team calls to confirm the mosque: one of the people, or the sender. */
export const CONTACT_SELF = 'self'

const MAX_PEOPLE = 20
/** The role a new row starts with, so the usual people need no extra tap. */
const FIRST_ROLES = ['imam', 'chairman', 'secretary']

const named = (people: RequestPerson[]) => people.filter((p) => p.name.trim())

/** The chosen person, or undefined when the sender is the contact (also when that person was removed). */
export function contactPerson(people: RequestPerson[], contact: string) {
  return named(people).find((p) => p.id === contact)
}

/** The people at a mosque being requested. Rows are edited in place, so nothing typed is lost on send. */
export function RequestPeople({
  people,
  onChange,
  contact,
  onContact,
}: {
  people: RequestPerson[]
  onChange: (next: RequestPerson[]) => void
  contact: string
  onContact: (id: string) => void
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { t } = useLanguage()
  const paper = paperColors(mode)
  const [openId, setOpenId] = useState<string | null>(null)
  const chosen = contactPerson(people, contact)

  const update = (id: string, patch: Partial<RequestPerson>) =>
    onChange(people.map((p) => (p.id === id ? { ...p, ...patch } : p)))

  const open = (id: string | null) => {
    onChange(people.filter((p) => p.id === id || p.name.trim() || p.mobile.trim()))
    setOpenId(id)
  }

  const add = () => {
    const kept = people.filter((p) => p.name.trim() || p.mobile.trim())
    const role = FIRST_ROLES.find((r) => !kept.some((p) => p.role === r)) ?? 'member'
    const id = `p${Date.now()}`
    onChange([...kept, { id, role, name: '', mobile: '' }])
    setOpenId(id)
  }

  return (
    <View>
      {people.map((person) =>
        person.id === openId ? (
          <View key={person.id} style={styles.editing}>
            <View style={styles.chips}>
              {MEMBER_ROLES.map((role) => {
                const on = person.role === role
                return (
                  <Pressable
                    key={role}
                    onPress={() => update(person.id, { role })}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    style={[styles.chip, on && styles.chipOn]}>
                    <Text style={[styles.chipText, on && styles.chipTextOn]}>{adminRoleLabel(role, t)}</Text>
                  </Pressable>
                )
              })}
            </View>
            <View style={styles.inputs}>
              <TextInput
                style={styles.input}
                value={person.name}
                onChangeText={(name) => update(person.id, { name })}
                placeholder={t('staff.name')}
                placeholderTextColor={paper.faint}
                maxLength={120}
              />
              <TextInput
                style={styles.input}
                value={person.mobile}
                onChangeText={(mobile) => update(person.id, { mobile })}
                placeholder={t('staff.mobile')}
                placeholderTextColor={paper.faint}
                keyboardType="phone-pad"
                maxLength={20}
              />
            </View>
            <View style={styles.actions}>
              <Pressable
                onPress={() => {
                  onChange(people.filter((p) => p.id !== person.id))
                  setOpenId(null)
                }}
                hitSlop={6}
                accessibilityRole="button"
                style={styles.textBtn}>
                <Text style={styles.removeText}>{t('staff.remove')}</Text>
              </Pressable>
              <Pressable onPress={() => open(null)} hitSlop={6} accessibilityRole="button" style={styles.doneBtn}>
                <Text style={styles.doneText}>{t('loc.done')}</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <Pressable key={person.id} onPress={() => open(person.id)} accessibilityRole="button" style={styles.row}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{initials(person.name)}</Text>
            </View>
            <View style={styles.rowText}>
              <Text style={styles.name} numberOfLines={1}>{person.name.trim() || t('staff.name')}</Text>
              {person.mobile.trim() ? <Text style={styles.meta} numberOfLines={1}>{person.mobile.trim()}</Text> : null}
            </View>
            <Text style={styles.tag} numberOfLines={1}>{adminRoleLabel(person.role, t)}</Text>
            <Ionicons name="pencil" size={16} color={paper.muted} />
          </Pressable>
        ),
      )}

      {people.length < MAX_PEOPLE ? (
        <Pressable onPress={add} accessibilityRole="button" style={styles.add}>
          <Ionicons name="add" size={18} color={paper.ink} />
          <Text style={styles.addText}>{t('addMosque.addPerson')}</Text>
        </Pressable>
      ) : null}
      <Text style={styles.meta}>{t('addMosque.peoplePermission')}</Text>

      <View style={styles.contact}>
        <Text style={styles.name}>{t('addMosque.contactTitle')}</Text>
        <View style={[styles.chips, styles.contactChips]}>
          {[...named(people).map((p) => ({ id: p.id, label: p.name.trim() })), { id: CONTACT_SELF, label: t('addMosque.contactMe') }].map(
            ({ id, label }) => {
              const on = id === (chosen?.id ?? CONTACT_SELF)
              return (
                <Pressable
                  key={id}
                  onPress={() => onContact(id)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  style={[styles.chip, on && styles.chipOn]}>
                  <Text style={[styles.chipText, on && styles.chipTextOn]} numberOfLines={1}>{label}</Text>
                </Pressable>
              )
            },
          )}
        </View>
      </View>
    </View>
  )
}

function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean)
  return words.slice(0, 2).map((w) => Array.from(w)[0]).join('').toUpperCase() || '?'
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const paper = paperColors(mode)
  return {
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: paper.line },
    rowText: { flex: 1, minWidth: 0 },
    avatar: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    avatarText: { fontFamily: 'Figtree_700Bold', fontSize: 12, color: paper.ink },
    name: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: paper.ink },
    meta: { fontFamily: 'Figtree_500Medium', fontSize: 12.5, lineHeight: 18, color: paper.muted },
    tag: {
      overflow: 'hidden',
      maxWidth: '40%',
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
      fontFamily: 'Figtree_700Bold',
      fontSize: 12,
      color: dark ? '#7FD6B4' : '#1F6B57',
      backgroundColor: dark ? '#17332C' : '#E3EFEA',
    },
    editing: { gap: 10, paddingVertical: 12, borderTopWidth: 1, borderTopColor: paper.line },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    chip: {
      maxWidth: '100%',
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: paper.line,
      backgroundColor: paper.chip,
    },
    chipOn: { backgroundColor: paper.ink, borderColor: paper.ink },
    chipText: { fontFamily: 'Figtree_600SemiBold', fontSize: 12.5, color: paper.muted },
    chipTextOn: { color: paper.onInk },
    inputs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    input: {
      flexGrow: 1,
      flexBasis: 200,
      minWidth: 0,
      borderWidth: 1,
      borderColor: paper.line,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 11,
      backgroundColor: paper.chip,
      color: paper.ink,
      fontFamily: 'Figtree_500Medium',
      fontSize: 14,
    },
    actions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8 },
    textBtn: { paddingHorizontal: 12, paddingVertical: 8 },
    removeText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.muted },
    doneBtn: { paddingHorizontal: 18, paddingVertical: 8, borderRadius: 999, backgroundColor: paper.ink },
    doneText: { fontFamily: 'Figtree_700Bold', fontSize: 13, color: paper.onInk },
    add: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      paddingVertical: 13,
      borderTopWidth: 1,
      borderTopColor: paper.line,
    },
    addText: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: paper.ink },
    contact: { marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: paper.line },
    contactChips: { marginTop: 8 },
  }
})
