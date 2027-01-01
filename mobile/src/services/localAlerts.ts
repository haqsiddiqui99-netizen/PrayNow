import { Platform } from 'react-native'
import { notificationBehavior } from '@/src/services/notificationDisplay'

const CHANNEL_ID = 'event-reminders'

export type OneShotAlert = { id: string; at: Date; title: string; body: string; /** Adds a button to this mosque's page. */ mosqueId?: string; type?: string; /** The name given to `setAlertButtons`. */ buttons?: string }

export type AlertSyncResult = 'scheduled' | 'off' | 'denied' | 'unsupported'

async function notifications() {
  if (Platform.OS === 'web') return null
  try {
    const Notifications = await import('expo-notifications')
    Notifications.setNotificationHandler({ handleNotification: notificationBehavior })
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
        name: 'Event reminders',
        importance: Notifications.AndroidImportance.HIGH,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        sound: 'default',
        enableVibrate: true,
      })
    }
    return Notifications
  } catch {
    return null
  }
}

/** Asks for permission to show alerts when needed. False when it was refused, or there is no way to show them. */
export async function askForAlerts(): Promise<boolean> {
  const Notifications = await notifications()
  if (!Notifications) return false
  const current = await Notifications.getPermissionsAsync().catch(() => null)
  return current?.granted || ((await Notifications.requestPermissionsAsync().catch(() => null))?.granted ?? false)
}

/** Buttons under an alert; `name` may not have - or : in it. Tapping one opens the app. */
export async function setAlertButtons(name: string, buttons: { id: string; title: string }[]) {
  const Notifications = await notifications()
  await Notifications?.setNotificationCategoryAsync(
    name,
    buttons.map(({ id, title }) => ({ identifier: id, buttonTitle: title, options: { opensAppToForeground: true } })),
  ).catch(() => null)
}

export async function dismissAlert(identifier: string) {
  const Notifications = await notifications()
  await Notifications?.dismissNotificationAsync(identifier).catch(() => {})
}

/** Takes the alerts of `group` whose id passes `which` out of the phone's list. */
export async function dismissAlerts(group: string, which: (id: string) => boolean) {
  const Notifications = await notifications()
  const shown = (await Notifications?.getPresentedNotificationsAsync().catch(() => [])) ?? []
  for (const { request } of shown) {
    const { data } = request.content
    if (data?.group === group && which(String(data.id))) await dismissAlert(request.identifier)
  }
}

const queues = new Map<string, Promise<unknown>>()

/**
 * Replace every alarm in `group` with the soonest future `alerts`, keeping at most `limit`
 * so the iOS cap of 64 pending notifications is shared fairly with prayer and mosque reminders.
 */
export function syncOneShotAlerts(
  group: string,
  alerts: OneShotAlert[],
  { askPermission = false, limit = 6 } = {},
): Promise<AlertSyncResult> {
  const run = (queues.get(group) ?? Promise.resolve()).then(() => runSync(group, alerts, askPermission, limit))
  queues.set(group, run.catch(() => {}))
  return run
}

async function runSync(group: string, alerts: OneShotAlert[], askPermission: boolean, limit: number): Promise<AlertSyncResult> {
  const Notifications = await notifications()
  if (!Notifications) return alerts.length ? 'unsupported' : 'off'

  const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => [])
  for (const request of scheduled) {
    if (request.content.data?.group === group) {
      await Notifications.cancelScheduledNotificationAsync(request.identifier).catch(() => {})
    }
  }

  const now = Date.now()
  const upcoming = alerts
    .filter((alert) => alert.at.getTime() > now + 1_000)
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, limit)
  // Asked for even when nothing is due yet, so alerts that start later are not lost.
  if (!upcoming.length && !askPermission) return 'off'

  let granted = (await Notifications.getPermissionsAsync().catch(() => null))?.granted ?? false
  if (!granted && askPermission) granted = (await Notifications.requestPermissionsAsync().catch(() => null))?.granted ?? false
  if (!granted) return 'denied'
  if (!upcoming.length) return 'off'

  for (const alert of upcoming) {
    await Notifications.scheduleNotificationAsync({
      // The same id each time, so an alert can only ever be planned once.
      identifier: `${group}-${alert.id}`,
      content: {
        title: alert.title,
        body: alert.body,
        sound: 'default',
        interruptionLevel: 'timeSensitive',
        priority: Notifications.AndroidNotificationPriority.HIGH,
        ...(alert.buttons ? { categoryIdentifier: alert.buttons } : {}),
        data: { type: alert.type ?? 'event_reminder', group, id: alert.id, refId: group, ...(alert.mosqueId ? { mosqueId: alert.mosqueId } : {}) },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: alert.at,
        ...(Platform.OS === 'android' ? { channelId: CHANNEL_ID } : {}),
      },
    }).catch(() => null)
  }
  return 'scheduled'
}
