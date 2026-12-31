import { useLanguage } from '@/src/context/LanguageContext'
import type { UserLocation } from '@/src/hooks/useLocation'

/** "Jajmau, Kanpur" for the location button, the same on every tab. */
export function useLocationText(location: UserLocation, loading: boolean): string {
  const { t, placeName } = useLanguage()
  if (loading) return t('common.updating')
  return [location.locality, location.supportedCity?.name ?? location.city].filter(Boolean).map(placeName).join(', ')
}
