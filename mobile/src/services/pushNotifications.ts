import { Platform } from 'react-native'
import Constants from 'expo-constants'
import * as Device from 'expo-device'
import { registerPushToken } from '@/src/services/api'
import { notificationBehavior } from '@/src/services/notificationDisplay'

export type ArrivedNotification = { id: string; title: string; body: string; data: Record<string, unknown>; /** The button that was tapped, if not the notification itself. */ action?: string }

type PushRequest = { identifier: string; content: { title: string | null; body: string | null; data?: Record<string, unknown> | null } }

const fromRequest = ({ identifier, content }: PushRequest): ArrivedNotification => ({
  id: identifier,
  title: content.title ?? '',
  body: content.body ?? '',
  data: content.data ?? {},
})

/** Expo Go (SDK 53+) no longer supports remote push on Android — skip the module entirely. */
function isExpoGo() {
  return Constants.appOwnership === 'expo'
}

/**
 * Calls `onOpen` when the user taps a push, including the tap that launched the app.
 * `only` picks which notifications this listener takes; the rest are left for the others.
 * Returns a cleanup function.
 */
export function listenForPushOpens(
  onOpen: (opened: ArrivedNotification) => void,
  only: (opened: ArrivedNotification) => boolean = () => true,
): () => void {
  if (isExpoGo() || Platform.OS === 'web') return () => {}

  let removed = false
  let remove: (() => void) | null = null

  void import('expo-notifications')
    .then(async (Notifications) => {
      if (removed) return
      const sub = Notifications.addNotificationResponseReceivedListener((response) => {
        const opened = { ...fromRequest(response.notification.request), action: response.actionIdentifier }
        openedAt = Date.now()
        if (only(opened)) onOpen(opened)
      })
      remove = () => sub.remove()
      const launch = await Notifications.getLastNotificationResponseAsync()
      if (launch) openedAt = Date.now()
      if (launch && !removed && only(fromRequest(launch.notification.request))) {
        onOpen({ ...fromRequest(launch.notification.request), action: launch.actionIdentifier })
        await Notifications.clearLastNotificationResponseAsync?.()
      }
    })
    .catch(() => {})

  return () => {
    removed = true
    remove?.()
  }
}

let openedAt = 0
/** True just after the app was opened or brought back by tapping a notification. */
export const openedByNotification = () => Date.now() - openedAt < 15_000

/** Calls `onArrive` when a push or a reminder arrives while the app is open. Returns a cleanup function. */
export function listenForPushArrivals(onArrive: (arrived: ArrivedNotification) => void): () => void {
  if (isExpoGo() || Platform.OS === 'web') return () => {}
  let removed = false
  let remove: (() => void) | null = null
  void import('expo-notifications')
    .then((Notifications) => {
      if (removed) return
      const sub = Notifications.addNotificationReceivedListener((notification) => {
        onArrive(fromRequest(notification.request))
      })
      remove = () => sub.remove()
    })
    .catch(() => {})
  return () => {
    removed = true
    remove?.()
  }
}

/** Request permission and register Expo push token with the API (logged-in users). */
export async function registerForPushNotificationsAsync(): Promise<string | null> {
  if (isExpoGo()) {
    return null
  }

  if (!Device.isDevice && Platform.OS !== 'web') {
    // Simulators often cannot receive push; still allow inbox.
    return null
  }

  try {
    const Notifications = await import('expo-notifications')

    Notifications.setNotificationHandler({ handleNotification: notificationBehavior })

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Mosque updates',
        importance: Notifications.AndroidImportance.HIGH,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      })
    }

    const { status: existing } = await Notifications.getPermissionsAsync()
    let finalStatus = existing
    if (existing !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync()
      finalStatus = status
    }
    if (finalStatus !== 'granted') return null

    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ??
      (Constants as { easConfig?: { projectId?: string } }).easConfig?.projectId

    const tokenResult = projectId
      ? await Notifications.getExpoPushTokenAsync({ projectId })
      : await Notifications.getExpoPushTokenAsync()
    const token = tokenResult.data
    if (token) {
      await registerPushToken(token, Platform.OS)
    }
    return token
  } catch (err) {
    console.warn('[push] token register skipped', err instanceof Error ? err.message : err)
    return null
  }
}
