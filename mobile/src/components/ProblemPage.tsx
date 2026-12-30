import AsyncStorage from '@react-native-async-storage/async-storage'
import { useRouter, useSegments, type ErrorBoundaryProps } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { paperColors } from '@/src/constants/theme'
import { isLanguageCode, translations, type LanguageCode, type TranslationKey } from '@/src/i18n/translations'
import { pageOf, reportProblem } from '@/src/services/problems'

/**
 * Shown in place of a page that broke. Whatever broke may be the theme or the language itself,
 * so this reads both from storage and leans on nothing else in the app.
 */
function ProblemPage({ error, retry, page, onHome }: ErrorBoundaryProps & { page: string; onHome?: () => void }) {
  const [look, setLook] = useState<{ language: LanguageCode; mode: 'light' | 'dark' } | null>(null)
  const [told, setTold] = useState(false)
  const [note, setNote] = useState('')
  const [noteState, setNoteState] = useState<'write' | 'sending' | 'sent'>('write')

  useEffect(() => {
    void SplashScreen.hideAsync().catch(() => {})
    void Promise.all([AsyncStorage.getItem('praynow.language'), AsyncStorage.getItem('praynow.theme')])
      .then(([language, mode]) => setLook({ language: isLanguageCode(language) ? language : 'en', mode: mode === 'dark' ? 'dark' : 'light' }))
      .catch(() => setLook({ language: 'en', mode: 'light' }))
  }, [])
  useEffect(() => {
    let alive = true
    void reportProblem(error, page).then((sent) => alive && setTold(sent))
    return () => {
      alive = false
    }
  }, [error, page])

  if (!look) return null
  const t = (key: TranslationKey) => translations[look.language][key] ?? translations.en[key]
  const paper = paperColors(look.mode)
  const rtl = look.language === 'ur' || look.language === 'ar'
  const sendNote = async () => {
    setNoteState('sending')
    await reportProblem(error, page, note.trim())
    setNoteState('sent')
  }
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: paper.page }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled">
      <View style={styles.inner}>
        <Text style={[styles.title, { color: paper.ink }]}>{t('problem.title')}</Text>
        <Text style={[styles.body, { color: paper.muted }]}>{t(told ? 'problem.told' : 'problem.again')}</Text>
        <View style={styles.row}>
          <Pressable onPress={() => void retry()} accessibilityRole="button" style={[styles.btn, { backgroundColor: paper.ink }]}>
            <Text style={[styles.btnText, { color: paper.onInk }]}>{t('common.retry')}</Text>
          </Pressable>
          {onHome ? (
            <Pressable onPress={onHome} accessibilityRole="button" style={[styles.btn, { backgroundColor: paper.chip }]}>
              <Text style={[styles.btnText, { color: paper.ink }]}>{t('problem.home')}</Text>
            </Pressable>
          ) : null}
        </View>
        <View style={[styles.card, { backgroundColor: paper.card, borderColor: paper.line }]}>
          {noteState === 'sent' ? (
            <Text style={[styles.ask, { color: paper.ink }]}>{t('problem.thanks')}</Text>
          ) : (
            <>
              <Text style={[styles.ask, { color: paper.ink }]}>{t('problem.what')}</Text>
              <TextInput
                value={note}
                onChangeText={setNote}
                maxLength={300}
                multiline
                placeholder={t('problem.example')}
                placeholderTextColor={paper.faint}
                accessibilityLabel={t('problem.what')}
                style={[styles.input, { color: paper.ink, borderColor: paper.line, backgroundColor: paper.page, textAlign: rtl ? 'right' : 'left' }]}
              />
              <Pressable
                onPress={() => void sendNote()}
                disabled={!note.trim() || noteState === 'sending'}
                accessibilityRole="button"
                style={[styles.btn, styles.send, { backgroundColor: paper.chip }, (!note.trim() || noteState === 'sending') && styles.dim]}>
                <Text style={[styles.btnText, { color: paper.ink }]}>{t('problem.send')}</Text>
              </Pressable>
            </>
          )}
        </View>
      </View>
    </ScrollView>
  )
}

/** One page broke. The tabs and the other pages still work. */
export function PageProblem(props: ErrorBoundaryProps) {
  const router = useRouter()
  // Kept from the first moment: going Home changes the segments while this is still up.
  const [page] = useState(pageOf(useSegments()))
  return <ProblemPage {...props} page={page} onHome={page ? () => router.replace('/') : undefined} />
}

/** Something around the pages broke, so there is no page to go to. */
export function AppProblemPage(props: ErrorBoundaryProps) {
  return <ProblemPage {...props} page="app" />
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20, paddingVertical: 72 },
  inner: { width: '100%', maxWidth: 480, alignSelf: 'center' },
  title: { fontFamily: 'Newsreader_600SemiBold', fontSize: 26, lineHeight: 38, textAlign: 'center' },
  body: { fontFamily: 'Figtree_500Medium', fontSize: 15, lineHeight: 24, textAlign: 'center', marginTop: 6 },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, marginTop: 20 },
  btn: { minHeight: 48, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24, borderRadius: 999 },
  btnText: { fontFamily: 'Figtree_700Bold', fontSize: 15 },
  card: { borderWidth: 1, borderRadius: 20, padding: 16, marginTop: 32 },
  ask: { fontFamily: 'Figtree_700Bold', fontSize: 15, lineHeight: 24, textAlign: 'center' },
  input: { fontFamily: 'Figtree_500Medium', fontSize: 15, minHeight: 76, borderWidth: 1, borderRadius: 14, padding: 12, marginTop: 10, textAlignVertical: 'top' },
  send: { marginTop: 10 },
  dim: { opacity: 0.5 },
})
