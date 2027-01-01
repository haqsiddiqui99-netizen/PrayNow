import { Stack, useSegments } from 'expo-router'
import { useEffect, useState } from 'react'
import { Platform } from 'react-native'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { AppToastHost } from '@/src/components/AppToast'
import { PageProblem } from '@/src/components/ProblemPage'
import { KeyboardLift } from '@/src/components/KeyboardLift'
import { AuthProvider } from '@/src/context/AuthContext'
import { CityPrayerProvider } from '@/src/context/CityPrayerContext'
import { HaramainAlertSync } from '@/src/components/HaramainAlertSync'
import { LastCallSync } from '@/src/components/LastCallSync'
import { LocationProvider } from '@/src/context/LocationContext'
import { MosqueNotifyProvider } from '@/src/context/MosqueNotifyContext'
import { InboxProvider } from '@/src/context/InboxContext'
import { LanguageProvider, useLanguage } from '@/src/context/LanguageContext'
import { ThemeProvider, useTheme } from '@/src/context/ThemeContext'
import { paperColors } from '@/src/constants/theme'
import { pageOf, setCurrentPage, watchProblems } from '@/src/services/problems'
import { loadAppFonts } from '@/src/utils/loadAppFonts'
import 'react-native-reanimated'

export { AppProblemPage as ErrorBoundary } from '@/src/components/ProblemPage'

/** Every page gets its own, so one broken page leaves the rest of the app working. */
export const unstable_settings = { screenErrorBoundary: PageProblem }

watchProblems()

SplashScreen.preventAutoHideAsync()

/** Keeps the status bar glyphs legible against the active header colour. */
function AppStatusBar() {
  const { mode } = useTheme()
  return <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
}

function RootStack() {
  const { t } = useLanguage()
  const page = pageOf(useSegments())
  useEffect(() => setCurrentPage(page), [page])
  const { mode } = useTheme()
  // Every page, so whatever box is being typed in stays above the keyboard.
  return (
    <KeyboardLift enabled={Platform.OS === 'android'} style={{ flex: 1, backgroundColor: paperColors(mode).page }}>
      <Stack screenOptions={{ headerShown: false, headerBackTitle: t('common.back') }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="login" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="admin" options={{ headerShown: false }} />
        <Stack.Screen name="mosque/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="notifications" options={{ headerShown: false }} />
        <Stack.Screen name="calendar" options={{ headerShown: false }} />
        <Stack.Screen name="tracker" options={{ headerShown: false }} />
        <Stack.Screen name="ai" options={{ headerShown: false, animation: 'slide_from_bottom' }} />
        <Stack.Screen name="quran" options={{ headerShown: false }} />
        <Stack.Screen name="zakat" options={{ headerShown: false }} />
        <Stack.Screen name="ramadan" options={{ headerShown: false }} />
        <Stack.Screen name="classes" options={{ headerShown: false }} />
        <Stack.Screen name="five" options={{ headerShown: false }} />
        <Stack.Screen name="jamaats" options={{ headerShown: false }} />
        <Stack.Screen name="eid" options={{ headerShown: false }} />
        <Stack.Screen name="donations" options={{ headerShown: false }} />
        <Stack.Screen name="submit-mosque" options={{ headerShown: false }} />
        <Stack.Screen name="help" options={{ headerShown: false }} />
        <Stack.Screen name="about" options={{ headerShown: false }} />
      </Stack>
    </KeyboardLift>
  )
}

export default function RootLayout() {
  const [appReady, setAppReady] = useState(false)

  useEffect(() => {
    void (async () => {
      try {
        await loadAppFonts()
      } catch (error) {
        console.warn('App fonts failed to preload:', error)
      } finally {
        setAppReady(true)
        await SplashScreen.hideAsync()
      }
    })()
  }, [])

  if (!appReady) return null

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <LanguageProvider>
          <AuthProvider>
            <CityPrayerProvider>
              <LocationProvider>
                <MosqueNotifyProvider>
                  <InboxProvider>
                    <AppStatusBar />
                    <RootStack />
                    <AppToastHost />
                    <HaramainAlertSync />
                    <LastCallSync />
                  </InboxProvider>
                </MosqueNotifyProvider>
              </LocationProvider>
            </CityPrayerProvider>
          </AuthProvider>
        </LanguageProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  )
}
