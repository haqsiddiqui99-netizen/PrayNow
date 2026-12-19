import { AppState } from 'react-native'

let barReady = false

/** The in-app bar is on screen and will show what arrives. */
export function setNotificationBarReady(ready: boolean) {
  barReady = ready
}

/**
 * How the phone treats a notification that arrives while the app runs. With the app open the bar at the
 * bottom shows it, so the phone only plays the sound. Android can't keep one in its list without also
 * showing its own banner, so there the app's Notifications page is the place to find it again.
 */
export async function notificationBehavior() {
  const inApp = barReady && AppState.currentState === 'active'
  return {
    shouldShowBanner: !inApp,
    shouldShowList: !inApp,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }
}
