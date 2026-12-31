import { Ionicons } from '@expo/vector-icons'
import { Stack, useRouter } from 'expo-router'
import { useEffect } from 'react'
import { Pressable } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { paperColors } from '@/src/constants/theme'
import { useTheme } from '@/src/context/ThemeContext'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { canManageMosques, isAppAdmin } from '@/src/utils/roles'

export default function AdminLayout() {
  const { user, isReady } = useAuth()
  const { t } = useLanguage()
  const router = useRouter()
  const { mode } = useTheme()
  const paper = paperColors(mode)
  const insets = useSafeAreaInsets()

  useEffect(() => {
    if (!isReady) return
    if (!user || !canManageMosques(user)) {
      router.replace('/(tabs)/more')
    }
  }, [isReady, user, router])

  if (!isReady || !user || !canManageMosques(user)) return null

  return (
    <Stack
      screenOptions={({ route }) => ({
        headerShown: true,
        // Every owner page ends above the phone's own buttons.
        contentStyle: { backgroundColor: paper.page, paddingBottom: insets.bottom },
        headerTintColor: paper.ink,
        headerStyle: { backgroundColor: paper.page },
        headerShadowVisible: false,
        headerTitleStyle: { fontFamily: 'Newsreader_600SemiBold', fontSize: 20, color: paper.ink },
        headerBackTitle: t('common.back'),
        // Always show a back arrow, even when the page was opened directly (sign-in, web refresh or a link).
        // With no history, the admin home goes to the app's Home and every other page to the admin home.
        headerLeft: () => (
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace(route.name === 'index' ? '/(tabs)' : '/admin'))}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={t('common.back')}
            style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: paper.card, alignItems: 'center', justifyContent: 'center', marginRight: 8 }}>
            <Ionicons name="chevron-back" size={20} color={paper.ink} />
          </Pressable>
        ),
      })}>
      <Stack.Screen name="index" options={{ title: isAppAdmin(user) ? t('owner.appAdmin') : t('admin.screenAdmin') }} />
      <Stack.Screen name="my-mosques" options={{ title: t('admin.screenAdmin') }} />
      <Stack.Screen name="mosque/[id]/index" options={{ title: t('admin.screenHub') }} />
      <Stack.Screen name="mosque/[id]/timings" options={{ title: t('admin.editTimes') }} />
      <Stack.Screen name="mosque/[id]/azan" options={{ title: t('admin.dashboard') }} />
      <Stack.Screen name="mosques" options={{ title: t('owner.allMosques') }} />
      <Stack.Screen name="mosque-form" options={{ title: t('owner.mosque') }} />
      <Stack.Screen name="mosque-requests" options={{ title: t('owner.requests') }} />
      <Stack.Screen name="corrections" options={{ title: t('correction.ownerTile') }} />
      <Stack.Screen name="donations" options={{ title: 'Donations' }} />
      <Stack.Screen name="feedback" options={{ title: 'Feedback' }} />
      <Stack.Screen name="daily-cards" options={{ title: 'Daily cards' }} />
      <Stack.Screen name="certificates" options={{ title: 'Certificates' }} />
      <Stack.Screen name="mosque-setup" options={{ title: 'Mosques to complete' }} />
      <Stack.Screen name="old-times" options={{ title: 'Old times' }} />
      <Stack.Screen name="app-problems" options={{ title: 'App problems' }} />
      <Stack.Screen name="password-resets" options={{ title: 'Password resets' }} />
      <Stack.Screen name="mosque-list" options={{ title: 'Mosque list' }} />
      <Stack.Screen name="managers" options={{ title: t('owner.admins') }} />
      <Stack.Screen name="manager-add" options={{ title: t('owner.adm.pageAdd') }} />
      <Stack.Screen name="halal-leads" options={{ title: 'Leads & enquiries' }} />
      <Stack.Screen name="azan-usage" options={{ title: 'Azan usage' }} />
      <Stack.Screen name="users" options={{ title: 'Users' }} />
      <Stack.Screen name="user/[id]" options={{ title: 'User' }} />
      <Stack.Screen name="eid" options={{ title: 'Moon dates' }} />
      <Stack.Screen name="city" options={{ title: t('owner.city') }} />
    </Stack>
  )
}
