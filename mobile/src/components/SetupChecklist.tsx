import { Ionicons } from '@expo/vector-icons'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import type { TranslationKey } from '@/src/i18n/translations'
import { updateAssignedMosque } from '@/src/services/api'
import { markNoJuma, type SetupId, type SetupItem } from '@/src/services/mosqueSetup'
import type { Mosque } from '@/src/types'
import { confirmAction } from '@/src/utils/confirm'

const LABEL: Record<SetupId, TranslationKey> = {
  times: 'setup.times',
  juma: 'setup.juma',
  school: 'setup.school',
  facilities: 'setup.facilities',
  imam: 'setup.imam',
}

/** What is still missing on the mosque's page, for the people who can add it. */
export function SetupChecklist({ mosqueId, items, onAdd, onChanged }: { mosqueId: string; items: SetupItem[]; onAdd: (id: SetupId) => void; onChanged: () => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t, digits } = useLanguage()
  const [error, setError] = useState('')
  const done = items.filter((item) => item.done).length

  const noJuma = async () => {
    if (!(await confirmAction(t('setup.noJuma'), t('setup.noJumaAsk'), t('setup.noJumaYes'), t('admin.cancel')))) return
    setError('')
    try {
      await markNoJuma(mosqueId)
      onChanged()
    } catch (e) {
      setError(e instanceof Error ? e.message : t('auth.failed'))
    }
  }
  return (
    <>
      <Text style={styles.title}>{t('setup.title')}</Text>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${(done / items.length) * 100}%` }]} />
      </View>
      <Text style={styles.sub}>{digits(t('setup.progress', { done, total: items.length }))}</Text>
      {items.map((item) => (
        <View key={item.id} style={styles.row} accessibilityLabel={item.done ? `${t(LABEL[item.id])}, ${t('setup.done')}` : undefined}>
          <Ionicons name={item.done ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={item.done ? (mode === 'dark' ? '#9FE0C8' : '#1B5E52') : paper.muted} />
          <View style={styles.grow}>
            <Text style={[styles.label, item.done && styles.dim]}>{t(LABEL[item.id])}</Text>
            {item.id === 'juma' && !item.done ? (
              <Pressable onPress={() => void noJuma()} hitSlop={6} accessibilityRole="button">
                <Text style={styles.link}>{t('setup.noJuma')}</Text>
              </Pressable>
            ) : null}
          </View>
          {item.done ? null : (
            <Pressable onPress={() => onAdd(item.id)} hitSlop={4} accessibilityRole="button" accessibilityLabel={`${t('setup.add')}: ${t(LABEL[item.id])}`} style={styles.add}>
              <Text style={styles.addText}>{t('setup.add')}</Text>
            </Pressable>
          )}
        </View>
      ))}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </>
  )
}

/** Adds the first imam. Later changes are made with the other people, on the mosque's form. */
export function ImamBox({ mosqueId, onSaved }: { mosqueId: string; onSaved: (mosque: Mosque) => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t } = useLanguage()
  const [name, setName] = useState('')
  const [mobile, setMobile] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const save = async () => {
    if (!name.trim()) return setError(t('setup.needImam'))
    setBusy(true)
    setError('')
    try {
      const saved = await updateAssignedMosque(mosqueId, { imams: [{ name: name.trim(), mobile: mobile.trim(), photo: '' }] })
      showToast(t('board.saved'), 'checkmark-circle')
      onSaved(saved)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('auth.failed'))
      setBusy(false)
    }
  }
  return (
    <>
      <Text style={styles.title}>{t('setup.imam')}</Text>
      <Text style={styles.sub}>{t('setup.imamHint')}</Text>
      <TextInput style={styles.input} value={name} onChangeText={setName} placeholder={t('staff.name')} placeholderTextColor={paper.muted} maxLength={120} />
      <TextInput
        style={styles.input}
        value={mobile}
        onChangeText={setMobile}
        placeholder={t('staff.mobile')}
        placeholderTextColor={paper.muted}
        keyboardType="phone-pad"
        maxLength={16}
      />
      <Pressable onPress={() => void save()} disabled={busy} accessibilityRole="button" style={[styles.save, busy && styles.half]}>
        <Text style={styles.saveText}>{busy ? t('admin.saving') : t('admin.save')}</Text>
      </Pressable>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const dark = mode === 'dark'
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 21, lineHeight: 25, letterSpacing: -0.3, color: paper.ink },
    track: { height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: paper.chip, marginTop: 12 },
    fill: { height: 6, borderRadius: 3, backgroundColor: dark ? '#9FE0C8' : '#1B5E52' },
    sub: { ...med, fontSize: 12.5, lineHeight: 17, color: paper.muted, marginTop: 5 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46, paddingVertical: 5 },
    grow: { flex: 1, minWidth: 0 },
    label: { fontFamily: 'Figtree_600SemiBold', fontSize: 14.5, lineHeight: 20, color: paper.ink },
    dim: { color: paper.muted },
    link: { ...med, fontSize: 12.5, lineHeight: 18, color: paper.muted, textDecorationLine: 'underline' },
    add: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 999, backgroundColor: paper.ink },
    addText: { ...bold, fontSize: 13, color: paper.onInk },
    input: { ...med, fontSize: 14, color: paper.ink, backgroundColor: paper.chip, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, marginTop: 10 },
    save: { alignItems: 'center', justifyContent: 'center', minHeight: 46, borderRadius: 23, backgroundColor: paper.ink, marginTop: 12 },
    saveText: { ...bold, fontSize: 15, color: paper.onInk },
    half: { opacity: 0.6 },
    error: { ...med, fontSize: 13, lineHeight: 18, color: dark ? '#FF9A8F' : '#8C1D18', marginTop: 8 },
  }
})
