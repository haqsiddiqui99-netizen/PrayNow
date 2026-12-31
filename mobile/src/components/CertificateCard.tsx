import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from 'expo-router'
import { useCallback, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { Linking, Pressable, Text, View } from 'react-native'
import { showToast } from '@/src/components/AppToast'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles, useTheme } from '@/src/context/ThemeContext'
import { certificateUrl, fetchMyCertificate, NEEDED_DAYS, type MyCertificate } from '@/src/services/certificates'
import { shareToWhatsApp } from '@/src/utils/share'

/** Read again when `page` changes: the times may have been checked there. */
export function useMyCertificate(mosqueId: string | undefined, page: string | null) {
  const [state, setState] = useState<{ id: string; data: MyCertificate | null } | null>(null)
  const latest = useRef(0)
  const reload = useCallback(async () => {
    if (!mosqueId) return
    const run = ++latest.current
    try {
      const data = await fetchMyCertificate(mosqueId)
      if (run === latest.current) setState({ id: mosqueId, data })
    } catch {
      // An older server has no certificates; the card is simply not there.
    }
  }, [mosqueId])
  useFocusEffect(
    useCallback(() => {
      void reload()
      // `page` is only a reason to read again.
    }, [reload, page]),
  )
  return { certificate: state && state.id === mosqueId ? state.data : null, reload }
}

/** On My mosque: the way to a thank-you certificate, and the certificate itself. */
export function CertificateCard({
  certificate,
  mosqueName,
  onCheck,
  Box,
}: {
  certificate: MyCertificate | null
  mosqueName: string
  onCheck: () => void
  Box: ComponentType<{ children: ReactNode }>
}) {
  const styles = useStyles()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const { t, digits } = useLanguage()
  if (!certificate) return null
  const { status, path, days, due, blocked } = certificate

  if (status === 'given' && path) {
    const url = certificateUrl(path)
    return (
      <Box>
        <Text style={styles.title}>{t('cert.ready')}</Text>
        <Text style={styles.sub}>{t('cert.readySub', { mosque: mosqueName })}</Text>
        <View style={styles.pair}>
          <Pressable onPress={() => void Linking.openURL(url).catch(() => showToast(t('auth.failed'), 'cloud-offline-outline'))} accessibilityRole="link" style={[styles.btn, styles.main]}>
            <Text style={[styles.btnText, styles.mainText]}>{t('cert.print')}</Text>
          </Pressable>
          <Pressable onPress={() => void shareToWhatsApp(`${t('cert.shareText', { mosque: mosqueName })}\n${url}`).catch(() => {})} accessibilityRole="button" style={styles.btn}>
            <Ionicons name="logo-whatsapp" size={17} color={paper.ink} />
            <Text style={styles.btnText}>{t('cert.share')}</Text>
          </Pressable>
        </View>
      </Box>
    )
  }
  if (status === 'waiting') {
    return (
      <Box>
        <Text style={styles.title}>{t('cert.done')}</Text>
        <Text style={styles.sub}>{t('cert.doneSub')}</Text>
      </Box>
    )
  }
  const note =
    blocked === 'report'
      ? t('cert.report')
      : blocked === 'answers'
        ? t('cert.answers')
        : days >= NEEDED_DAYS
          ? t('cert.last')
          : days === 0 && due
            ? t('cert.start')
            : due
              ? t('cert.keepGoing')
              : t('cert.checked')
  return (
    <Box>
      <Text style={styles.title}>{t('cert.progress', { days, needed: NEEDED_DAYS })}</Text>
      <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: NEEDED_DAYS, now: days, text: digits(days) }}>
        <View style={[styles.fill, { width: `${Math.round((days / NEEDED_DAYS) * 100)}%` }]} />
      </View>
      <Text style={styles.sub}>{note}</Text>
      {due ? (
        <Pressable onPress={onCheck} accessibilityRole="button" style={[styles.btn, styles.main, styles.single]}>
          <Text style={[styles.btnText, styles.mainText]}>{t('cert.check')}</Text>
        </Pressable>
      ) : null}
    </Box>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    title: { fontFamily: 'Figtree_700Bold', fontSize: 15, lineHeight: 20, color: paper.ink },
    sub: { fontFamily: 'Figtree_500Medium', fontSize: 13, lineHeight: 18, color: paper.muted, marginTop: 4 },
    track: { height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: paper.chip, marginTop: 10, marginBottom: 4 },
    fill: { height: 8, borderRadius: 4, backgroundColor: paper.accent },
    pair: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
    btn: { flexGrow: 1, flexBasis: 130, flexDirection: 'row', gap: 8, minHeight: 46, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.chip },
    main: { backgroundColor: paper.ink },
    single: { flexGrow: 0, flexBasis: 'auto', marginTop: 12 },
    btnText: { fontFamily: 'Figtree_700Bold', fontSize: 14, color: paper.ink, textAlign: 'center' },
    mainText: { color: paper.onInk },
  }
})
