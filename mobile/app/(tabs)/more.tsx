import { useRouter } from 'expo-router'
import { useBottomTabBarHeight } from 'expo-router/js-tabs'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { MoreFeed } from '@/src/components/MoreFeed'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { useLocation } from '@/src/hooks/useLocation'
import { isAppAdmin } from '@/src/utils/roles'

export default function MoreScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const tabBarHeight = useBottomTabBarHeight()
  const { user } = useAuth()
  const { language, setLanguage } = useLanguage()
  const { location } = useLocation()

  return (
    <MoreFeed
      topInset={insets.top}
      bottomInset={tabBarHeight}
      guest={!user}
      showAppAdmin={isAppAdmin(user)}
      city={location.supportedCity?.name ?? location.city}
      lat={location.lat}
      lon={location.lng}
      language={language}
      onLanguage={setLanguage}
      onSignIn={() => router.push('/login')}
      onAppAdmin={() => router.push('/admin')}
      managePrompt={user?.role === 'app_user'}
      onQibla={() => router.push('/(tabs)/qibla')}
      onAddMosque={() => router.push('/submit-mosque')}
      onCalendar={() => router.push('/calendar')}
      onTracker={() => router.push('/tracker')}
      onHalal={() => router.push('/halal')}
      onDuas={() => router.push('/(tabs)/duas')}
      onQuran={() => router.push('/quran')}
      onZakat={() => router.push('/zakat')}
    />
  )
}
