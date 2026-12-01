import { useRouter, type Href } from 'expo-router'
import { useCallback } from 'react'

/** A screen opened from a link, a notification or a web reload has no history, so fall back to a real page. */
export function useGoBack(fallback: Href = '/') {
  const router = useRouter()
  return useCallback(() => {
    if (router.canGoBack()) router.back()
    else router.replace(fallback)
  }, [router, fallback])
}
