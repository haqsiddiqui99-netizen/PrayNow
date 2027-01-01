import { Ionicons } from '@expo/vector-icons'
import { useState } from 'react'
import { Modal, Pressable, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { dateKey, type Excused, type QazaCounts, type QazaPlan, type QazaStore } from '@/src/services/prayerTracker'
import { confirmAction } from '@/src/utils/confirm'
import { finishDay, perDay, planDays, planProgress } from '@/src/utils/qazaPlan'

const MAX_YEARS = 60
const PRESETS = [
  { years: 0, months: 6, label: 'plan.half' },
  { years: 1, months: 0, label: 'plan.one' },
  { years: 2, months: 0, label: 'plan.two' },
] as const
const OFF = [0, 5, 7, 10]

function useShow() {
  const { digits, language } = useLanguage()
  const locale = language === 'hi' ? 'hi-IN' : language === 'ur' ? 'ur-PK' : language === 'ar' ? 'ar' : 'en-IN'
  return {
    count: (n: number) => digits(n.toLocaleString('en-IN')),
    date: (day: Date) => digits(day.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })),
  }
}

/** Old missed prayers, a few a day: an offer to plan them, then how far it is. */
export function QazaPlanCard({
  qaza,
  balance,
  excused,
  onPlan,
}: {
  qaza: QazaStore
  balance: QazaCounts
  excused: Excused
  onPlan: (plan: QazaPlan | null) => void
}) {
  const styles = useStyles()
  const { t } = useLanguage()
  const { mode } = useTheme()
  const show = useShow()
  const [open, setOpen] = useState(false)
  const today = new Date()
  const { plan } = qaza
  const progress = plan ? planProgress(qaza, plan, balance, today, excused) : null
  const sheet = open ? (
    <PlanSheet
      plan={plan ?? null}
      onClose={() => setOpen(false)}
      onPlan={(next) => {
        setOpen(false)
        onPlan(next)
      }}
    />
  ) : null

  if (!plan || !progress) {
    return (
      <>
        <Pressable onPress={() => setOpen(true)} accessibilityRole="button" style={({ pressed }) => [styles.card, styles.row, pressed && styles.pressed]}>
          <View style={styles.copy}>
            <Text style={styles.label}>{t('plan.offer')}</Text>
            <Text style={styles.detail}>{t('plan.offerSub')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={paperColors(mode).muted} />
        </Pressable>
        {sheet}
      </>
    )
  }

  const { left, prayed, week, behind } = progress
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.copy}>
          <Text style={styles.detail}>{t('plan.left')}</Text>
          <Text style={styles.big}>{show.count(left)}</Text>
        </View>
        <Pressable onPress={() => setOpen(true)} accessibilityRole="button" style={({ pressed }) => [styles.chip, pressed && styles.pressed]}>
          <Text style={styles.chipText}>{t('plan.change')}</Text>
        </Pressable>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${prayed + left ? (prayed / (prayed + left)) * 100 : 100}%` }]} />
      </View>
      {left ? (
        <>
          <Text style={styles.detail}>{t('plan.doneBy', { n: show.count(perDay(plan)), date: show.date(finishDay(left, plan, today)) })}</Text>
          <Text style={styles.detail}>
            {[t('plan.week', { n: show.count(week) }), behind ? t('plan.behind', { n: show.count(behind) }) : ''].filter(Boolean).join(' · ')}
          </Text>
        </>
      ) : (
        <Text style={styles.detail}>{t('plan.finished')}</Text>
      )}
      {sheet}
    </View>
  )
}

function PlanSheet({ plan, onClose, onPlan }: { plan: QazaPlan | null; onClose: () => void; onPlan: (plan: QazaPlan | null) => void }) {
  const styles = useStyles()
  const { t, digits } = useLanguage()
  const { mode } = useTheme()
  const insets = useSafeAreaInsets()
  const show = useShow()
  const [years, setYears] = useState(plan?.years ?? 1)
  const [months, setMonths] = useState(plan?.months ?? 0)
  const [off, setOff] = useState(plan?.off ?? 0)
  const [each, setEach] = useState(plan?.each ?? 1)
  const [witr, setWitr] = useState(plan?.witr ?? false)
  const isPreset = PRESETS.some((item) => item.years === years && item.months === months)
  const [other, setOther] = useState(!isPreset)

  const days = planDays({ years, months, off })
  const count = days * (witr ? 6 : 5)
  const remove = async () => {
    if (await confirmAction(t('plan.remove'), t('plan.removeAsk'), t('plan.remove'), t('admin.cancel'))) onPlan(null)
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.backdrop, { paddingTop: insets.top + 24 }]}>
        <Pressable style={styles.dismiss} onPress={onClose} accessibilityLabel={t('common.close')} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} accessibilityViewIsModal>
          <View style={styles.row}>
            <Text style={[styles.title, styles.copy]} accessibilityRole="header">
              {t('plan.title')}
            </Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('common.close')} style={styles.close}>
              <Ionicons name="close" size={19} color={paperColors(mode).ink} />
            </Pressable>
          </View>
          <ScrollView bounces={false} style={styles.scroll}>
            <Text style={styles.question}>{t('plan.howMuch')}</Text>
            <View style={styles.choices}>
              {PRESETS.map((item) => (
                <Choice
                  key={item.label}
                  on={!other && item.years === years && item.months === months}
                  label={t(item.label)}
                  onPress={() => {
                    setOther(false)
                    setYears(item.years)
                    setMonths(item.months)
                  }}
                />
              ))}
              <Choice on={other} label={t('plan.other')} onPress={() => setOther(true)} />
            </View>
            {other ? (
              <View style={styles.steppers}>
                <Stepper label={t('plan.years')} value={years} max={MAX_YEARS} onChange={setYears} />
                <Stepper label={t('plan.months')} value={months} max={11} onChange={setMonths} />
              </View>
            ) : null}
            <Text style={styles.question}>{t('plan.howMany')}</Text>
            <View style={styles.choices}>
              {[1, 2].map((n) => (
                <Choice key={n} on={each === n} label={t('plan.each', { n: digits(n) })} onPress={() => setEach(n)} />
              ))}
            </View>
            <Text style={styles.question}>{t('plan.witr')}</Text>
            <View style={styles.choices}>
              <Choice on={witr} label={t('plan.yes')} onPress={() => setWitr(true)} />
              <Choice on={!witr} label={t('plan.no')} onPress={() => setWitr(false)} />
            </View>
            <Text style={styles.detail}>{t('plan.scholar')}</Text>
            <Text style={styles.question}>{t('plan.off')}</Text>
            <View style={styles.choices}>
              {OFF.map((n) => (
                <Choice key={n} on={off === n} label={digits(n)} onPress={() => setOff(n)} />
              ))}
            </View>
          </ScrollView>
          <Text style={styles.sum}>
            {t('plan.sum', { count: show.count(count), n: show.count(perDay({ each, witr })), date: show.date(finishDay(count, { each, witr }, new Date())) })}
          </Text>
          <Pressable
            onPress={() => days > 0 && onPlan({ years, months, off, each, witr, from: plan?.from ?? dateKey() })}
            disabled={days === 0}
            accessibilityRole="button"
            style={({ pressed }) => [styles.main, (pressed || days === 0) && styles.pressed]}>
            <Text style={styles.mainText}>{t(plan ? 'five.save' : 'plan.start')}</Text>
          </Pressable>
          {plan ? (
            <Pressable onPress={() => void remove()} accessibilityRole="button" style={({ pressed }) => [styles.remove, pressed && styles.pressed]}>
              <Text style={styles.removeText}>{t('plan.remove')}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Modal>
  )
}

function Choice({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) {
  const styles = useStyles()
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" aria-checked={on} style={({ pressed }) => [styles.choice, on && styles.choiceOn, pressed && styles.pressed]}>
      <Text style={[styles.chipText, styles.center, on && styles.choiceTextOn]}>{label}</Text>
    </Pressable>
  )
}

function Stepper({ label, value, max, onChange }: { label: string; value: number; max: number; onChange: (value: number) => void }) {
  const styles = useStyles()
  const { mode } = useTheme()
  const { digits } = useLanguage()
  const ink = paperColors(mode).ink
  return (
    <View style={styles.stepper}>
      <Text style={[styles.detail, styles.center]}>{label}</Text>
      <View style={styles.row}>
        <Pressable onPress={() => onChange(Math.max(0, value - 1))} accessibilityRole="button" accessibilityLabel={`${label} −`} style={({ pressed }) => [styles.step, pressed && styles.pressed]}>
          <Ionicons name="remove" size={20} color={ink} />
        </Pressable>
        <Text style={[styles.stepValue, styles.copy, styles.center]}>{digits(value)}</Text>
        <Pressable onPress={() => onChange(Math.min(max, value + 1))} accessibilityRole="button" accessibilityLabel={`${label} +`} style={({ pressed }) => [styles.step, pressed && styles.pressed]}>
          <Ionicons name="add" size={20} color={ink} />
        </Pressable>
      </View>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  const med = { fontFamily: 'Figtree_500Medium' } as const
  const bold = { fontFamily: 'Figtree_700Bold' } as const
  return {
    card: { marginHorizontal: 12, marginTop: 12, padding: 16, borderRadius: 22, backgroundColor: paper.card, borderWidth: 1, borderColor: paper.line, gap: 4 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    copy: { flex: 1, minWidth: 0 },
    center: { textAlign: 'center' },
    label: { ...bold, fontSize: 15, lineHeight: 20, color: paper.ink },
    detail: { ...med, fontSize: 13, lineHeight: 18, color: paper.muted },
    big: { fontFamily: 'Newsreader_600SemiBold', fontSize: 34, lineHeight: 40, color: paper.ink },
    track: { height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: paper.chip, marginVertical: 8 },
    fill: { height: 8, minWidth: 8, borderRadius: 4, backgroundColor: mode === 'dark' ? '#9FE0CB' : '#155E4D' },
    chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    chipText: { ...bold, fontSize: 13, color: paper.ink },
    pressed: { opacity: 0.6 },
    backdrop: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(6,14,20,0.5)' },
    dismiss: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    sheet: { width: '100%', maxWidth: 560, flexShrink: 1, paddingHorizontal: 18, paddingTop: 18, borderTopLeftRadius: 26, borderTopRightRadius: 26, backgroundColor: paper.card },
    title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 23, lineHeight: 29, color: paper.ink },
    close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    scroll: { flexGrow: 0, flexShrink: 1 },
    question: { ...bold, fontSize: 15, lineHeight: 20, color: paper.ink, marginTop: 16, marginBottom: 8 },
    choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 },
    choice: { flexGrow: 1, minHeight: 42, paddingHorizontal: 14, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    choiceOn: { backgroundColor: paper.accent },
    choiceTextOn: { color: paper.onAccent },
    steppers: { flexDirection: 'row', gap: 16, marginTop: 6 },
    stepper: { flex: 1, minWidth: 0, gap: 4 },
    step: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    stepValue: { ...bold, fontSize: 18, color: paper.ink },
    sum: { ...bold, fontSize: 14, lineHeight: 20, color: paper.ink, marginTop: 14, marginBottom: 12, textAlign: 'center' },
    main: { minHeight: 50, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.accent },
    mainText: { ...bold, fontSize: 15, color: paper.onAccent },
    remove: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
    removeText: { ...bold, fontSize: 14, color: mode === 'dark' ? '#FF9A8F' : '#8C1D18' },
  }
})
