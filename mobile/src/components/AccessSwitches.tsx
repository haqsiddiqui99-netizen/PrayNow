import { Pressable, Text, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles } from '@/src/context/ThemeContext'
import type { TranslationKey } from '@/src/i18n/translations'
import { PERMISSIONS, defaultPermissions, permissionLabel, samePermissions, withMain, type Permission } from '@/src/utils/adminAccess'
import { adminRoleLabel } from '@/src/utils/adminRoles'

type Props = {
  role: string
  value: Permission[]
  onChange: (next: Permission[]) => void
  isMain?: boolean
  /** App owner only: choosing the main admin and Full access. */
  onMain?: (isMain: boolean) => void
  /** Main admins cannot give Donations; they ask for it. Leave out for the app owner. */
  askDonations?: { asked: boolean; onAsk?: () => void }
}

/** The five switches that decide what one admin can do at one mosque. */
export function AccessSwitches({ role, value, onChange, isMain = false, onMain, askDonations }: Props) {
  const styles = useStyles()
  const { t } = useLanguage()
  const defaults = defaultPermissions(role).filter((p) => !askDonations || p !== 'donations')
  const compared = askDonations ? value.filter((p) => p !== 'donations') : value
  const usual = Boolean(role) && samePermissions(compared, defaults)
  const reset = () => onChange(askDonations && value.includes('donations') ? [...defaults, 'donations'] : defaults)
  const all = PERMISSIONS.every((p) => value.includes(p))

  return (
    <View>
      <View style={styles.head}>
        <Text style={styles.title}>{t('access.title')}</Text>
        {!isMain && role && !usual ? (
          <Pressable onPress={reset} hitSlop={8} accessibilityRole="button" style={styles.reset}>
            <Text style={styles.resetText}>{t('access.defaults')}</Text>
          </Pressable>
        ) : null}
      </View>
      {onMain ? (
        <>
          <Row
            title={t('access.main')}
            sub={t('access.mainSub')}
            on={isMain}
            onPress={() => {
              if (!isMain) onChange(withMain(value))
              onMain(!isMain)
            }}
          />
          <Row title={t('access.full')} sub={t('access.fullSub')} on={all} onPress={() => onChange(all ? (isMain ? withMain([]) : defaults) : [...PERMISSIONS])} />
        </>
      ) : null}
      {PERMISSIONS.map((permission) => {
        const on = value.includes(permission)
        const title = t(permissionLabel(permission))
        const sub = t(`access.${permission}Sub` as TranslationKey)
        if (permission === 'donations' && askDonations) {
          return (
            <View key={permission} style={styles.row}>
              <View style={styles.grow}>
                <Text style={styles.name}>{title}</Text>
                <Text style={styles.sub}>{on ? sub : askDonations.asked ? t('access.asked') : t('access.ownerOnly')}</Text>
              </View>
              {on ? (
                <Text style={styles.state}>{t('admin.stateOn')}</Text>
              ) : !askDonations.asked && askDonations.onAsk ? (
                <Pressable onPress={askDonations.onAsk} hitSlop={8} accessibilityRole="button" style={styles.reset}>
                  <Text style={styles.resetText}>{t('access.ask')}</Text>
                </Pressable>
              ) : null}
            </View>
          )
        }
        return (
          <Row
            key={permission}
            title={title}
            sub={sub}
            on={on}
            locked={isMain && permission !== 'donations'}
            onPress={() => onChange(PERMISSIONS.filter((p) => (p === permission ? !on : value.includes(p))))}
          />
        )
      })}
      <Text style={styles.note} accessibilityLiveRegion="polite">
        {isMain ? t('access.mainNote') : !role ? '' : usual ? t('access.usual', { role: adminRoleLabel(role, t) }) : t('access.changed')}
      </Text>
    </View>
  )
}

function Row({ title, sub, on, locked = false, onPress }: { title: string; sub: string; on: boolean; locked?: boolean; onPress: () => void }) {
  const styles = useStyles()
  return (
    <Pressable
      style={[styles.row, locked && styles.locked]}
      disabled={locked}
      onPress={onPress}
      accessibilityRole="switch"
      aria-checked={on}
      accessibilityLabel={title}>
      <View style={styles.grow}>
        <Text style={styles.name}>{title}</Text>
        <Text style={styles.sub}>{sub}</Text>
      </View>
      <View style={[styles.track, on && styles.trackOn]}>
        <View style={styles.knob} />
      </View>
    </Pressable>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  const med = { fontFamily: 'Figtree_500Medium' } as const
  return {
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 34, marginTop: 12, marginBottom: 4 },
    title: { ...bold, flexShrink: 1, fontSize: 14, color: paper.ink },
    reset: { borderWidth: 1, borderColor: paper.line, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
    resetText: { ...bold, fontSize: 12.5, color: paper.ink },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: paper.line },
    locked: { opacity: 0.6 },
    grow: { flex: 1, minWidth: 0 },
    name: { ...bold, fontSize: 14, color: paper.ink },
    sub: { ...med, fontSize: 12.5, lineHeight: 17, color: paper.muted, marginTop: 1 },
    state: { ...bold, fontSize: 13, color: mode === 'dark' ? '#6EE7A0' : '#0E6B35' },
    track: { width: 42, height: 24, borderRadius: 12, padding: 2, backgroundColor: paper.faint, alignItems: 'flex-start' },
    trackOn: { backgroundColor: mode === 'dark' ? '#2E9B62' : '#0E6B35', alignItems: 'flex-end' },
    knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#FFFFFF' },
    note: { ...med, fontSize: 12.5, lineHeight: 17, color: paper.muted, paddingTop: 10, borderTopWidth: 1, borderTopColor: paper.line },
  }
})
