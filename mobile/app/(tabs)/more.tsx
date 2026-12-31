import { useRouter } from 'expo-router'
import { useState } from 'react'
import { useBottomTabBarHeight } from 'expo-router/js-tabs'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { CityPickerSheet } from '@/src/components/CityPickerSheet'
import { MoreFeed } from '@/src/components/MoreFeed'
import { useAuth } from '@/src/context/AuthContext'
import { useLanguage } from '@/src/context/LanguageContext'
import { useLocation } from '@/src/hooks/useLocation'
import { useLocationText } from '@/src/hooks/useLocationText'
import { isAppAdmin } from '@/src/utils/roles'

export default function MoreScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const tabBarHeight = useBottomTabBarHeight()
  const { user } = useAuth()
  const { language, setLanguage } = useLanguage()
  const {
    location,
    loading: locLoading,
    locateCity,
    selectCity,
    selectSavedLocation,
    removeSavedLocation,
    searchAddress,
    savedLocations,
  } = useLocation()
  const locationText = useLocationText(location, locLoading)
  const [cityPickerOpen, setCityPickerOpen] = useState(false)
  const selectedLocationId =
    savedLocations.find(
      (item) =>
        item.city === location.city &&
        Math.abs(item.lat - location.lat) < 0.02 &&
        Math.abs(item.lng - location.lng) < 0.02,
    )?.id ??
    savedLocations[0]?.id ??
    null

  return (
    <>
      <MoreFeed
        topInset={insets.top}
        bottomInset={tabBarHeight}
        guest={!user}
        showAppAdmin={isAppAdmin(user)}
        city={location.supportedCity?.name ?? location.city}
        locationText={locationText}
        onPressLocation={() => setCityPickerOpen(true)}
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
      <CityPickerSheet
        visible={cityPickerOpen}
        selectedLocationId={selectedLocationId}
        selectedCityName={location.supportedCity?.name ?? location.city}
        savedLocations={savedLocations}
        onSelectCity={selectCity}
        onSelectSavedLocation={selectSavedLocation}
        onRemoveSavedLocation={removeSavedLocation}
        onSearchAddress={searchAddress}
        searching={locLoading}
        onUseCurrentLocation={locateCity}
        onClose={() => setCityPickerOpen(false)}
      />
    </>
  )
}
